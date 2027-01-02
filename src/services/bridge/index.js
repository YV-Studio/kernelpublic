'use strict';

// Pont entre le bot et le tableau de bord web (site PHP sur un autre hébergeur).
// Le BOT appelle le site (jamais l'inverse) : aucune adresse publique n'est nécessaire côté bot.
//   - toutes les 5 minutes : envoie l'état des serveurs (statistiques, réglages, liste des gérants)
//   - en continu : le bot laisse une requête ouverte sur le site (attente longue, 15 s par défaut) ; le site la rend dès qu'un
//     changement est demandé. Délai de quelques dixièmes de seconde au lieu de 10 s. Si l'hébergeur refuse ces requêtes longues,
//     le bot revient tout seul à une vérification toutes les 3 s, puis réessaie plus tard.
// Actif seulement si DASHBOARD_API_URL et DASHBOARD_API_SECRET sont renseignés.

const fs = require('fs');
const client = require('../../client');
const logger = require('../../utils/logger');
const { describeError } = require('../../utils/errorCodes');
const { startJob } = require('../jobs');
const { BOT_VERSION, OWNER_ID, paths } = require('../../config');
const { getGuildConfig } = require('../../storage/guildConfig');
const { createClient } = require('./client');
const { buildGuildSnapshot, MANAGE } = require('./snapshot');
const { applyAction } = require('./actions');
const { generateCode, hashCode, formatCode } = require('./loginCode');
const blacklist = require('../blacklist');
const { parseLoginRequest, identifyFromCode } = require('./discordLogin');
const { flushSiteErasures } = require('../privacy');
const { receiveExport, sizeText } = require('./export');

const SYNC_MS = 10 * 1000;       // vérification classique (secours)
const SYNC_FAST_MS = 3 * 1000;   // vérification de secours quand l'attente longue ne marche pas
const DEFAULT_WAIT_SECONDS = 15;
const LONG_POLL_RETRY_MS = 10 * 60 * 1000;
const PUSH_MS = 5 * 60 * 1000;
const BATCH_BYTES = 400 * 1024;
const MEMBER_FETCH_LIMIT = 5000;
const ACK_MAX_BYTES = 1_800_000; // le site refuse une requête de plus de 3 Mo : les gros résultats (exports) partent en plusieurs fois
const TEST_MAX_BYTES = 100 * 1024 * 1024; // un test ne copie pas plus de 100 Mo sans accord explicite

function readSettings(env = process.env) {
    const url = (env.DASHBOARD_API_URL || '').trim().replace(/\/+$/, '');
    const secret = (env.DASHBOARD_API_SECRET || '').trim();
    if (!url && !secret) return { enabled: false };
    if (!url || !secret) return { enabled: false, problem: 'DASHBOARD_API_URL et DASHBOARD_API_SECRET doivent être renseignés ensemble.' };
    if (secret.length < 32) return { enabled: false, problem: 'DASHBOARD_API_SECRET trop court (32 caractères minimum).' };
    const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url);
    if (!url.startsWith('https://') && !local) return { enabled: false, problem: 'DASHBOARD_API_URL doit commencer par https:// (le secret ne doit jamais circuler en clair).' };
    const asked = Number(env.DASHBOARD_LONGPOLL_SECONDS);
    const waitSeconds = env.DASHBOARD_LONGPOLL_SECONDS === undefined || env.DASHBOARD_LONGPOLL_SECONDS === '' || !Number.isFinite(asked) ? DEFAULT_WAIT_SECONDS : Math.max(0, Math.min(25, Math.round(asked)));
    return { enabled: true, url, secret, waitSeconds };
}

function createBridge({ discordClient = client, settings, fetchImpl, discordFetch, log = logger, clock = Date.now, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
    const api = createClient({ baseUrl: settings.url, secret: settings.secret, fetchImpl });
    const pendingAcks = [];
    const membersLoaded = new Set();
    const verified = new Map(); // serveur -> Map(personne -> expiration) : gérants vérifiés en direct par k!dashboard (valable 6 h, comme une session)
    let failures = 0;
    let waitUntil = 0;
    let wasDown = false;
    let exporting = false;

    async function tellOwner(text) {
        if (!OWNER_ID) return;
        try {
            const user = await discordClient.users.fetch(OWNER_ID);
            await user.send(text);
        } catch {
            // messages privés fermés : le journal du bot garde l'information
        }
    }

    // Le site annonce que son stockage approche de la limite : on copie TOUT vers le bot, en tâche de fond.
    function startExport(offer) {
        if (exporting || !offer?.id) return;
        exporting = true;
        log.info('bridge', `Stockage du site à ${offer.percent} % : copie complète vers le bot`);
        (async () => {
            try {
                await tellOwner(`Le site du tableau de bord est rempli à **${offer.percent} %** (${sizeText(offer.usedBytes)}). Je copie tout vers le bot, je te préviens à la fin.`);
                const result = await receiveExport({ api, offer, rootDir: paths.siteBackups, log });
                const clean = result.cleanup;
                const cleanText = clean.mode === 'real'
                    ? ` Nettoyage du site : **${clean.deleted} fichier(s) supprimés** (${sizeText(clean.freedBytes)} libérés) après vérification SHA-256 de chacun, ${clean.keptCount} gardés par prudence, code du site intact. Cette copie est maintenant le SEUL exemplaire des fichiers supprimés : ne la supprime pas.`
                    : ' Rien n\'a été supprimé sur le site : pense à faire de la place.';
                const text = result.complete
                    ? `Copie du site terminée : ${result.files} fichiers (${sizeText(result.bytes)}, tous vérifiés par SHA-256) et ${result.rows} enregistrements, dans \`${result.dir}\`.${cleanText}`
                    : `Copie du site INCOMPLÈTE : ${result.files} fichiers copiés, **${result.skippedCount} non copiés** (pas assez de place sur le bot ou liste trop longue). La base est entière.${clean.mode === 'real' ? ` Seuls les fichiers copiés et vérifiés ont été supprimés du site (${clean.deleted}).` : ''} Détails : \`${result.dir}/LISEZMOI.txt\`.`;
                log.info('bridge', text);
                await tellOwner(text);
            } catch (error) {
                log.warn('bridge', 'Copie du site échouée', error);
                await api.call('export_done', { id: offer.id, ok: false, message: String(error.message).slice(0, 200) }).catch(() => {});
                await tellOwner(`La copie du site vers le bot a échoué : ${error.message}. Je réessaie dans une heure.`);
            } finally {
                exporting = false;
            }
        })();
    }

    // Le bot doit connaître les membres du serveur pour savoir qui a "Gérer le serveur".
    async function ensureMembers(guild) {
        if (membersLoaded.has(guild.id) || guild.memberCount > MEMBER_FETCH_LIMIT) return;
        membersLoaded.add(guild.id);
        await Promise.race([guild.members.fetch(), new Promise((resolve) => setTimeout(resolve, 20000))]).catch(() => {});
    }

    function botStatus() {
        const guilds = [...discordClient.guilds.cache.values()];
        return {
            ownerId: OWNER_ID || null,
            // Bouton « Se connecter avec Discord » du site : affiché seulement si le Client Secret est rempli chez le bot.
            oauthClientId: settings.discordSecret ? discordClient.application?.id || null : null,
            version: BOT_VERSION,
            uptime: Math.round(process.uptime()),
            ping: discordClient.ws.ping,
            memoryMb: Math.round(process.memoryUsage().rss / 1048576),
            guilds: guilds.length,
            users: guilds.reduce((n, g) => n + g.memberCount, 0),
            pro: guilds.filter((g) => getGuildConfig(g.id).isPro).length,
            // Liste des serveurs du bot (nom, taille, propriétaire, date d'arrivée) pour le propriétaire du bot : rien de plus (pas de contenu).
            servers: guilds.sort((a, b) => b.memberCount - a.memberCount).slice(0, 300).map((g) => ({ id: g.id, name: g.name, members: g.memberCount, isPro: Boolean(getGuildConfig(g.id).isPro), ownerId: g.ownerId || null, joinedAt: g.joinedTimestamp || null })),
            blacklist: blacklist.snapshot(),
            guildIds: guilds.map((g) => g.id),
        };
    }

    // Envoie les serveurs demandés (ou tous) par paquets de taille raisonnable ; l'état du bot part avec le premier.
    async function pushGuilds(ids, { withBot = false } = {}) {
        const guilds = (ids ? ids.map((id) => discordClient.guilds.cache.get(id)).filter(Boolean) : [...discordClient.guilds.cache.values()]);
        let batch = [];
        let size = 0;
        let first = true;
        const flush = async () => {
            if (!batch.length && !(first && withBot)) return;
            await api.call('push', { ...(first && withBot ? { bot: botStatus() } : {}), guilds: batch });
            first = false;
            batch = [];
            size = 0;
        };
        for (const guild of guilds) {
            await ensureMembers(guild);
            const snapshot = buildGuildSnapshot(guild, verifiedManagers(guild.id));
            const length = JSON.stringify(snapshot).length;
            if (batch.length && size + length > BATCH_BYTES) await flush();
            batch.push(snapshot);
            size += length;
        }
        await flush();
    }

    // Prochaines réponses à envoyer : 50 au plus, et pas trop lourdes ensemble (toujours au moins une).
    function takeAcks() {
        let count = 0;
        let bytes = 0;
        while (count < Math.min(50, pendingAcks.length)) {
            bytes += Buffer.byteLength(JSON.stringify(pendingAcks[count]));
            if (count > 0 && bytes > ACK_MAX_BYTES) break;
            count++;
        }
        return pendingAcks.splice(0, count);
    }

    // Nouveaux messages reçus par les formulaires du site : le propriétaire du bot est prévenu, sans le contenu.
    async function announceMessages({ contact = 0, report = 0 }) {
        const parts = [...(report ? [`**${report}** signalement(s) de contenu`] : []), ...(contact ? [`**${contact}** message(s) de contact`] : [])];
        if (parts.length) await tellOwner(`Nouveau sur le site : ${parts.join(' et ')}. À lire dans l'onglet Bot du tableau de bord : <${settings.url}/>`);
    }

    // Un tour : envoie les réponses en attente, récupère les changements demandés (en attendant jusqu'à `wait` secondes qu'il y en ait),
    // les applique, répond TOUT DE SUITE (avant d'envoyer l'état des serveurs, plus lourd), puis met l'état à jour.
    // Retourne { worked } : y a-t-il eu quelque chose à faire ?
    async function sync({ wait = 0, depth = 0 } = {}) {
        const acks = takeAcks();
        let reply;
        try {
            reply = await api.call('sync', { acks, ...(wait > 0 ? { wait } : {}) }, wait > 0 ? { timeoutMs: wait * 1000 + 10000 } : undefined);
        } catch (error) {
            pendingAcks.unshift(...acks);
            throw error;
        }
        if (reply.export) startExport(reply.export);
        if (reply.messages) announceMessages(reply.messages).catch(() => {});
        const touched = new Set(reply.refresh || []);
        const actions = reply.actions || [];
        let pushBot = false;
        for (const action of actions) {
            const result = await (action?.field === 'oauth' ? discordLogin(action) : applyAction(discordClient, action)).catch((error) => {
                log.warn('bridge', `Changement ${action?.id} impossible`, error);
                return { ok: false, message: describeError(error) };
            });
            pendingAcks.push({
                id: action.id, ok: result.ok, message: result.message,
                ...(action.field === 'voice' ? { voice: true, data: result.data } : {}),
                ...(action.field === 'privacy' ? { privacy: true, data: result.data } : {}),
            });
            if (String(action.field).startsWith('owner_')) pushBot = true; // la liste des serveurs ou la blacklist a changé
            else if (action.field === 'privacy') for (const id of result.guildIds || []) touched.add(id);
            else if (result.ok && action.field !== 'voice' && action.field !== 'oauth') touched.add(action.guildId);
        }
        // Les réponses partent d'abord : la page du site n'attend ni l'envoi de l'état, ni le prochain tour.
        if (actions.length && depth === 0) await sync({ depth: 1 });
        if (pushBot) await pushGuilds([...touched], { withBot: true });
        else if (touched.size) await pushGuilds([...touched]);
        return { worked: actions.length > 0 || touched.size > 0 };
    }

    // Une erreur réseau ne casse rien : on réessaie avec une pause qui s'allonge (10 s, 20 s... 5 min) et on ne remplit pas les logs.
    function guarded(name, run) {
        return async () => {
            if (!discordClient.isReady() || clock() < waitUntil) return;
            try {
                await run();
                if (wasDown) log.info('bridge', 'Liaison avec le tableau de bord rétablie');
                failures = 0;
                wasDown = false;
            } catch (error) {
                failures++;
                waitUntil = clock() + Math.min(5 * 60 * 1000, SYNC_MS * 2 ** Math.min(failures, 5));
                wasDown = true;
                if (failures === 1 || failures % 30 === 0) log.warn('bridge', `Liaison avec le tableau de bord impossible (${name}) : ${error.message}`);
            }
        };
    }

    // Test demandé par le propriétaire (k!site) : c'est le BOT qui propose la copie au site, sans attendre
    // que le stockage soit plein. Vraie copie complète (même chemin de code), rangée dans un dossier "test_..." puis supprimée.
    async function testExport({ keep = false, force = false, clean = false } = {}) {
        if (exporting) throw new Error('Une copie du site est déjà en cours : attends sa fin.');
        exporting = true;
        try {
            const started = Date.now();
            const { offer } = await api.call('export_request', { test: true });
            if (offer.usedBytes > TEST_MAX_BYTES && !force) {
                const error = new Error(`Le site occupe ${sizeText(offer.usedBytes)} : un test copierait tout. Relance avec \`tout:oui\` si c'est voulu.`);
                error.tooBig = true;
                throw error;
            }
            // Nettoyage réel demandé (clean) : la copie devient le SEUL exemplaire des fichiers supprimés du site, donc elle est gardée.
            const result = await receiveExport({ api, offer, rootDir: paths.siteBackups, log, test: true, cleanup: clean ? 'real' : 'dry' });
            const kept = keep || (clean && result.cleanup.deleted > 0);
            if (!kept) await fs.promises.rm(result.dir, { recursive: true, force: true });
            return { ...result, offer, kept, seconds: Math.max(1, Math.round((Date.now() - started) / 1000)) };
        } finally {
            exporting = false;
        }
    }

    // k!dashboard : le BOT connaît l'identité Discord de la personne (le site ne peut pas joindre Discord). Il crée un code,
    // envoie son empreinte au site (instantané : c'est le bot qui appelle), et le donne à la personne en message privé.
    const registerLogin = (user, hash) => api.call('login_code', { hash, userId: user.id, name: user.globalName || user.username, avatar: user.avatar || null });

    async function issueLoginCode(user) {
        const code = generateCode();
        await registerLogin(user, hashCode(code));
        return formatCode(code);
    }

    function verifiedManagers(guildId) {
        const people = verified.get(guildId);
        if (!people) return [];
        for (const [userId, until] of people) if (until < Date.now()) people.delete(userId);
        return [...people.keys()];
    }

    // Serveurs où le bot est présent ET que cette personne gère (propriétaire, ou permission « Gérer le serveur » / Administrateur).
    async function managedGuilds(user) {
        const found = [];
        for (const guild of discordClient.guilds.cache.values()) {
            if (guild.ownerId === user.id) { found.push(guild); continue; }
            const member = guild.members.cache.get(user.id) || (guild.memberCount <= MEMBER_FETCH_LIMIT ? await guild.members.fetch(user.id).catch(() => null) : null);
            if (member?.permissions?.has(MANAGE)) found.push(guild);
        }
        return found;
    }

    // k!dashboard : crée le code ET envoie tout de suite au site les serveurs de cette personne (au lieu d'attendre 5 minutes),
    // puis dit ce qu'il a vu : la personne sait aussitôt si le bot la voit comme gérante, et si l'envoi au site a échoué.
    async function prepareLogin(user) {
        const code = await issueLoginCode(user);
        const { guilds, pushError } = await shareManagedGuilds(user);
        // Lien de connexion en un clic : le code est dans la partie après le # (jamais envoyée au serveur, absente des journaux).
        const link = `${settings.url}/#code=${code.replace('-', '')}`;
        return { code, link, guilds: guilds.map((guild) => guild.name), pushError };
    }

    async function shareManagedGuilds(user) {
        const guilds = await managedGuilds(user);
        for (const guild of guilds) {
            if (!verified.has(guild.id)) verified.set(guild.id, new Map());
            verified.get(guild.id).set(user.id, Date.now() + 6 * 60 * 60 * 1000);
        }
        let pushError = null;
        try {
            await pushGuilds(guilds.map((guild) => guild.id), { withBot: true });
        } catch (error) {
            pushError = error.message;
        }
        return { guilds, pushError };
    }

    // Bouton « Se connecter avec Discord » : le bot vérifie l'identité auprès de Discord, puis l'enregistre sur le site pour CE navigateur
    // (empreinte reçue avec la demande), comme un code de k!dashboard.
    async function discordLogin(action) {
        const request = parseLoginRequest(action.value);
        const clientId = discordClient.application?.id;
        if (!request || !settings.discordSecret || !clientId) return { ok: false, message: 'Connexion Discord indisponible. Utilise k!dashboard.' };
        const { user, error, setup } = await identifyFromCode({ code: request.code, clientId, clientSecret: settings.discordSecret, redirectUri: `${settings.url}/callback.php`, fetchImpl: discordFetch });
        if (setup) log.warn('bridge', `Connexion Discord du site impossible : ${setup}`);
        if (!user) return { ok: false, message: error };
        if (blacklist.isUserBlacklisted(user.id)) return { ok: false, message: 'Tu n\'as plus accès à ce bot. Pour contester, utilise la page Contact.' };
        await registerLogin(user, request.hash);
        await shareManagedGuilds(user);
        return { ok: true, message: 'Connecté' };
    }

    // Boucle de synchronisation. Mode « long » : requêtes qui attendent côté site. Mode « court » : secours.
    let running = false;
    let mode = settings.waitSeconds > 0 ? 'long' : 'short';
    let longFailures = 0;
    let retryLongAt = 0;

    async function loop() {
        while (running) {
            if (!discordClient.isReady() || clock() < waitUntil) { await sleep(1000); continue; }
            if (mode === 'short' && settings.waitSeconds > 0 && retryLongAt && clock() >= retryLongAt) { mode = 'long'; longFailures = 0; retryLongAt = 0; }
            const started = clock();
            try {
                const { worked } = await sync({ wait: mode === 'long' ? settings.waitSeconds : 0 });
                if (wasDown) log.info('bridge', 'Liaison avec le tableau de bord rétablie');
                failures = 0;
                wasDown = false;
                longFailures = 0;
                // Un site qui ne sait pas attendre répond tout de suite : on ne le harcèle pas (2 s au plus rapproché).
                const took = clock() - started;
                if (mode === 'long' && !worked && took < 1500) await sleep(2000 - took);
                else if (mode === 'short') await sleep(settings.waitSeconds > 0 ? SYNC_FAST_MS : SYNC_MS);
            } catch (error) {
                failures++;
                if (mode === 'long' && ++longFailures >= 3) {
                    // L'hébergeur refuse peut-être les requêtes longues : on passe en vérification courte, on réessaie dans 10 min.
                    mode = 'short';
                    retryLongAt = clock() + LONG_POLL_RETRY_MS;
                    log.warn('bridge', `Attente longue impossible (${error.message}) : vérification toutes les ${SYNC_FAST_MS / 1000} s, nouvel essai dans 10 min`);
                }
                waitUntil = clock() + Math.min(5 * 60 * 1000, SYNC_MS * 2 ** Math.min(failures, 5));
                wasDown = true;
                if (failures === 1 || failures % 30 === 0) log.warn('bridge', `Liaison avec le tableau de bord impossible (synchro) : ${error.message}`);
            }
        }
    }

    function start() {
        startJob({ name: 'bridge-push', intervalMs: PUSH_MS, run: guarded('envoi', async () => { await pushGuilds(null, { withBot: true }); await flushSiteErasures(api); }), initialDelayMs: 20_000 });
        running = true;
        setTimeout(() => { loop().catch((error) => log.warn('bridge', 'Boucle de synchronisation arrêtée', error)); }, 25_000).unref?.();
        log.info('bridge', `Tableau de bord web relié : ${settings.url} (${settings.waitSeconds > 0 ? `attente longue ${settings.waitSeconds} s` : 'vérification toutes les 10 s'})`);
    }

    function stop() { running = false; }

    // Pour les tests et la reprise : lance la boucle tout de suite.
    function runLoop() { running = true; return loop(); }

    return { start, stop, runLoop, get mode() { return mode; }, sync, pushGuilds, botStatus, pendingAcks, api, testExport, issueLoginCode, prepareLogin, get exporting() { return exporting; } };
}

// Liaison en cours (une seule) : les commandes du bot s'en servent (k!testbackup).
let current = null;
const getBridge = () => current;
const setBridge = (bridge) => { current = bridge; };

function startBridge() {
    const settings = readSettings();
    if (!settings.enabled) {
        if (settings.problem) logger.warn('bridge', `Tableau de bord web désactivé : ${settings.problem}`);
        return null;
    }
    const bridge = createBridge({ settings: { ...settings, discordSecret: (process.env.DISCORD_CLIENT_SECRET || '').trim() } });
    bridge.start();
    current = bridge;
    return bridge;
}

module.exports = { startBridge, createBridge, readSettings, getBridge, setBridge };
