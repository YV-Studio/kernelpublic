'use strict';

// Données personnelles : export, suppression, refus du suivi, durées de conservation (RGPD et règles développeurs de Discord).
// Les durées écrites ici sont celles annoncées dans la politique de confidentialité du site (legal.php) : change les deux ensemble.

const client = require('../client');
const logger = require('../utils/logger');
const { time } = require('../config');
const { getGuildConfig, saveGuildConfig, listStoredGuildIds, rewriteWithoutBackup, deleteGuildConfig } = require('../storage/guildConfig');
const { globalData, saveGlobalData } = require('../storage/globalData');
const { purgeOrphanBackups } = require('../storage/depopBackups');
const { pruneDaily } = require('./dailyStats');

const RETENTION = {
    leftMemberMs: 90 * time.DAY,       // activité d'un membre parti du serveur
    leftGuildMs: 30 * time.DAY,        // toutes les données d'un serveur que le bot a quitté
    moderationMs: 3 * 365 * time.DAY,  // avertissements et historique des sanctions
    auditMs: 365 * time.DAY,           // journal des changements de configuration
};

// Données « par membre » simples : { [userId]: valeur }.
const ACTIVITY_MAPS = {
    messageCount: 'messages comptés', voiceTime: 'secondes en vocal', levelXp: 'XP', lastLevelMessageXp: 'dernier gain d\'XP',
    coins: 'pièces', lastDaily: 'dernier bonus quotidien', routeProgress: 'participation à la Route de l\'Infini',
    birthdays: 'anniversaire',
};
const has = (object, key) => Object.prototype.hasOwnProperty.call(object || {}, key);
const iso = (value) => (Number.isFinite(value) && value > 0 ? new Date(value).toISOString() : null);

// ----- Refus du suivi (droit d'opposition) -----

function optOutMap() {
    if (!globalData.trackingOptOut || typeof globalData.trackingOptOut !== 'object') globalData.trackingOptOut = {};
    return globalData.trackingOptOut;
}
const isOptedOut = (userId) => has(optOutMap(), userId);

function setOptOut(userId, refused) {
    if (refused) optOutMap()[userId] = Date.now();
    else delete optOutMap()[userId];
    saveGlobalData();
}

// ----- Export -----

const allGuildIds = () => [...new Set([...client.guilds.cache.keys(), ...listStoredGuildIds()])];

function exportGuild(config, userId) {
    const out = {};
    const activity = {};
    for (const [key, label] of Object.entries(ACTIVITY_MAPS)) if (has(config[key], userId)) activity[label] = config[key][userId];
    if (Object.keys(activity).length) out.activite = activity;
    if (has(config.leftMembers, userId)) out.departDuServeur = iso(config.leftMembers[userId]);

    // La personne qui t'a invité est quelqu'un d'autre : seul le fait est dans l'export.
    const invited = Object.values(config.invites.joins).filter((id) => id === userId).length;
    if (invited || has(config.invites.joins, userId)) out.invitations = { membresInvites: invited, arriveeParInvitationConnue: has(config.invites.joins, userId) };

    const add = (key, list) => { if (list.length) out[key] = list; };
    // L'identité du modérateur est celle d'une autre personne : elle n'est pas dans l'export.
    add('avertissements', (config.warnings[userId] || []).map((entry) => ({ raison: entry.reason, date: entry.date || iso(entry.timestamp), cas: entry.case ?? null })));
    add('sanctions', config.modLogs.filter((log) => log.userId === userId).map((log) => ({ cas: log.case ?? null, type: log.type, raison: log.reason, date: iso(log.timestamp) })));
    add('sanctionsPrononcees', config.modLogs.filter((log) => log.moderatorId === userId).map((log) => ({ cas: log.case ?? null, type: log.type, date: iso(log.timestamp) })));
    add('motsInterditsEcrits', (config.autoModStrikes[userId] || []).map((at) => iso(at)));
    add('changementsDeConfiguration', config.auditLog.filter((entry) => entry.userId === userId).map((entry) => ({ date: iso(entry.at), texte: entry.text })));
    add('rolesTemporaires', config.tempRoles.filter((entry) => entry.userId === userId).map((entry) => ({ role: entry.roleId, expire: iso(entry.expiresAt) })));
    add('confessions', Object.values(config.confessions).filter((entry) => entry.authorId === userId).map((entry) => ({ texte: entry.content, date: iso(entry.createdAt) })));
    add('reponsesAnonymes', Object.values(config.confessions).flatMap((entry) => Object.values(entry.anonMessages || {}))
        .filter((entry) => entry.authorId === userId).map((entry) => ({ texte: entry.content, date: iso(entry.createdAt) })));
    add('confessionsAimees', Object.entries(config.confessions).filter(([, entry]) => (entry.likes || []).includes(userId)).map(([id]) => id));
    add('textesEnAttente', config.pendingConfessions.filter((entry) => entry.authorId === userId).map((entry) => ({ texte: entry.text, publicationPrevue: iso(entry.publishAt) })));
    add('votesSuggestions', Object.entries(config.suggestionVotes).flatMap(([id, votes]) => [
        ...((votes.for || []).includes(userId) ? [{ message: id, vote: 'pour' }] : []),
        ...((votes.against || []).includes(userId) ? [{ message: id, vote: 'contre' }] : []),
    ]));
    add('sondages', config.polls.filter((poll) => poll.creatorId === userId || has(poll.votes, userId))
        .map((poll) => ({ question: poll.question, auteur: poll.creatorId === userId, vote: has(poll.votes, userId) ? poll.choices[poll.votes[userId]] : null })));
    add('giveaways', config.giveaways.filter((entry) => entry.hostedBy === userId || entry.participants.includes(userId) || entry.winners.includes(userId))
        .map((entry) => ({ lot: entry.prize, organisateur: entry.hostedBy === userId, participant: entry.participants.includes(userId), gagnant: entry.winners.includes(userId), fin: iso(entry.endsAt) })));
    add('rappels', config.reminders.filter((entry) => entry.userId === userId).map((entry) => ({ texte: entry.message, date: iso(entry.dueAt) })));
    add('ticketsOuverts', Object.values(config.tickets.open).filter((entry) => entry.userId === userId).map((entry) => ({ numero: entry.number, ouvert: iso(entry.openedAt) })));
    if (has(config.tempVoice.profiles, userId)) out.sauvegardesDeVocal = config.tempVoice.profiles[userId];
    add('vocauxOuverts', Object.entries(config.tempVoice.rooms).filter(([, room]) => room.ownerId === userId).map(([id]) => id));
    return Object.keys(out).length ? out : null;
}

function exportUserData(userId) {
    const servers = [];
    for (const guildId of allGuildIds()) {
        const data = exportGuild(getGuildConfig(guildId), userId);
        if (data) servers.push({ serveur: client.guilds.cache.get(guildId)?.name || null, id: guildId, ...data });
    }
    const banned = globalData.blacklist?.users && has(globalData.blacklist.users, userId) ? globalData.blacklist.users[userId] : null;
    const channels = Object.values(globalData.interserveurs).flatMap((frequency) => frequency.channels || []);
    return {
        identifiantDiscord: userId,
        serveurs: servers,
        global: {
            rappelsEnMessagePrive: (globalData.dmReminders || []).filter((entry) => entry.userId === userId).map((entry) => ({ texte: entry.message, date: iso(entry.dueAt) })),
            suiviRefuseDepuis: isOptedOut(userId) ? iso(optOutMap()[userId]) : null,
            exclusionDuBot: banned ? { raison: banned.reason || null, date: iso(banned.at) } : null,
            interserveurs: {
                frequencesCreees: Object.values(globalData.interserveurs).filter((frequency) => frequency.ownerId === userId).length,
                salonsRelies: channels.filter((channel) => channel.linkedBy === userId).length,
            },
        },
        nonInclus: [
            'Les messages publiés sur Discord (salons, tickets, journaux) : ils sont chez Discord et gérés par chaque serveur.',
            'L\'identité des autres personnes (modérateurs, personne qui t\'a invité, membres qui t\'ont mis dans une liste de leur vocal).',
        ],
    };
}

// ----- Suppression -----

// Activité seulement (compteurs, niveaux, anniversaire, sauvegardes de vocal). Retourne true si quelque chose a été retiré.
function eraseActivity(config, userId) {
    let changed = false;
    const drop = (map, key) => { if (has(map, key)) { delete map[key]; changed = true; } };
    for (const key of Object.keys(ACTIVITY_MAPS)) drop(config[key], userId);
    for (const key of Object.keys(config.birthdayNotified)) if (key.endsWith(`-${userId}`)) drop(config.birthdayNotified, key);
    drop(config.tempVoice.profiles, userId);
    drop(config.leftMembers, userId);
    for (const [id, inviter] of Object.entries(config.invites.joins)) if (id === userId || inviter === userId) drop(config.invites.joins, id);
    if (config.routeState.lastUserId === userId) { config.routeState.lastUserId = null; changed = true; }
    return changed;
}

function eraseGuild(config, userId) {
    let changed = eraseActivity(config, userId);
    const filter = (owner, key, keep) => {
        const next = owner[key].filter(keep);
        if (next.length !== owner[key].length) { owner[key] = next; changed = true; }
    };
    const set = (entry, key, value) => { entry[key] = value; changed = true; };
    const notMe = (id) => id !== userId;

    filter(config, 'pendingConfessions', (entry) => entry.authorId !== userId);
    filter(config, 'reminders', (entry) => entry.userId !== userId);
    for (const confession of Object.values(config.confessions)) {
        // Le message anonyme déjà publié reste sur Discord : le bot ne garde plus aucun lien avec son auteur.
        if (confession.authorId === userId) set(confession, 'authorId', null);
        if (Array.isArray(confession.likes)) filter(confession, 'likes', notMe);
        if (has(confession.anonMap, userId)) { delete confession.anonMap[userId]; changed = true; }
        for (const reply of Object.values(confession.anonMessages || {})) if (reply.authorId === userId) set(reply, 'authorId', null);
    }
    for (const votes of Object.values(config.suggestionVotes)) {
        if (Array.isArray(votes.for)) filter(votes, 'for', notMe);
        if (Array.isArray(votes.against)) filter(votes, 'against', notMe);
    }
    for (const poll of config.polls) {
        if (has(poll.votes, userId)) { delete poll.votes[userId]; changed = true; }
        if (poll.creatorId === userId) { set(poll, 'creatorId', null); poll.creatorTag = 'un membre'; }
    }
    for (const entry of config.giveaways) {
        filter(entry, 'participants', notMe);
        filter(entry, 'winners', notMe);
        if (entry.hostedBy === userId) set(entry, 'hostedBy', null);
    }
    return changed;
}

// Ce qui reste après une suppression, et pourquoi (affiché à la personne).
function keptReasons(userId) {
    const kept = [];
    const configs = allGuildIds().map((id) => getGuildConfig(id));
    if (configs.some((c) => c.warnings[userId]?.length || c.modLogs.some((log) => log.userId === userId || log.moderatorId === userId) || c.autoModStrikes[userId]?.length)) {
        kept.push('Avertissements et sanctions : gardés pour la sécurité des serveurs (3 ans au plus). Demande leur retrait aux administrateurs du serveur, ou au contact du site.');
    }
    if (configs.some((c) => c.auditLog.some((entry) => entry.userId === userId))) kept.push('Changements de configuration que tu as faits : gardés 1 an au plus, pour savoir qui a modifié un serveur.');
    if (configs.some((c) => c.tempRoles.some((entry) => entry.userId === userId))) kept.push('Rôles temporaires en cours : gardés jusqu\'à leur fin, pour pouvoir les retirer.');
    if (configs.some((c) => Object.values(c.tickets.open).some((entry) => entry.userId === userId))) kept.push('Tickets ouverts : gardés jusqu\'à leur fermeture.');
    if (configs.some((c) => Object.values(c.tempVoice.rooms).some((room) => room.ownerId === userId))) kept.push('Vocal temporaire ouvert : gardé jusqu\'à sa fermeture.');
    if (Object.values(globalData.interserveurs).some((frequency) => frequency.ownerId === userId)) kept.push('Fréquences interserveurs que tu as créées : ton identifiant sert à savoir qui les gère. Supprime la fréquence pour l\'effacer.');
    if (has(globalData.blacklist?.users, userId)) kept.push('Ton exclusion du bot : gardée tant qu\'elle est en vigueur.');
    if (isOptedOut(userId)) kept.push('Ton refus du suivi : gardé pour pouvoir le respecter.');
    return kept;
}

// Supprime les données d'un membre partout. Les copies de sécurité (.bak) des serveurs touchés sont supprimées aussi.
function eraseUserData(userId) {
    const guildIds = [];
    require('./voiceTracker').forgetUser(userId);
    for (const guildId of allGuildIds()) {
        if (!eraseGuild(getGuildConfig(guildId), userId)) continue;
        guildIds.push(guildId);
    }
    // Aussi pour les serveurs non modifiés : une copie .bak peut contenir une donnée déjà retirée du fichier principal.
    for (const guildId of allGuildIds()) rewriteWithoutBackup(guildId);

    if (Array.isArray(globalData.dmReminders)) globalData.dmReminders = globalData.dmReminders.filter((entry) => entry.userId !== userId);
    for (const frequency of Object.values(globalData.interserveurs)) {
        for (const channel of frequency.channels || []) if (channel.linkedBy === userId) channel.linkedBy = null;
    }
    saveGlobalData();
    logger.info('privacy', `Suppression de données personnelles effectuée (${guildIds.length} serveur(s))`);
    return { guildIds, kept: keptReasons(userId) };
}

// ----- Partie gardée par le site (historique des demandes, messages de contact...) -----

const bridge = () => require('./bridge').getBridge();

async function exportSiteData(userId) {
    const current = bridge();
    if (!current) return null;
    const reply = await current.api.call('privacy_export', { userId });
    return reply.data || null;
}

// Si le site ne répond pas, la suppression est gardée en attente et refaite plus tard (flushSiteErasures).
async function eraseSiteData(userId) {
    const current = bridge();
    if (!current) return true;
    try {
        await current.api.call('privacy_erase', { userId });
        return true;
    } catch (error) {
        logger.warn('privacy', 'Suppression côté site impossible pour l\'instant, nouvel essai plus tard', error);
        globalData.pendingSiteErasures = [...new Set([...(globalData.pendingSiteErasures || []), userId])];
        saveGlobalData();
        return false;
    }
}

async function flushSiteErasures(api) {
    for (const userId of [...(globalData.pendingSiteErasures || [])]) {
        await api.call('privacy_erase', { userId });
        globalData.pendingSiteErasures = globalData.pendingSiteErasures.filter((id) => id !== userId);
        saveGlobalData();
    }
}

// Le site affiche des noms (membres actifs, sanctions) : on lui renvoie l'état des serveurs touchés.
async function refreshSite(guildIds) {
    const current = bridge();
    const present = guildIds.filter((id) => client.guilds.cache.has(id));
    if (current && present.length) await current.pushGuilds(present).catch((error) => logger.warn('privacy', 'Mise à jour du site reportée', error));
}

// ----- Conservation limitée (tâche quotidienne) -----

function noteMemberLeft(config, userId, now = Date.now()) {
    config.leftMembers[userId] = now;
}

function pruneGuildData(config, now = Date.now()) {
    let changed = pruneDaily(config, now);
    for (const [userId, leftAt] of Object.entries(config.leftMembers)) {
        if (now - leftAt > RETENTION.leftMemberMs) changed = eraseActivity(config, userId) || changed;
    }
    const recent = (limit, field) => (entry) => !Number.isFinite(entry[field]) || now - entry[field] <= limit;
    const keep = (owner, key, test) => {
        const next = owner[key].filter(test);
        if (next.length !== owner[key].length) { owner[key] = next; changed = true; }
    };
    keep(config, 'modLogs', recent(RETENTION.moderationMs, 'timestamp'));
    keep(config, 'auditLog', recent(RETENTION.auditMs, 'at'));
    for (const userId of Object.keys(config.warnings)) {
        if (!Array.isArray(config.warnings[userId])) continue;
        keep(config.warnings, userId, recent(RETENTION.moderationMs, 'timestamp'));
        if (config.warnings[userId].length === 0) { delete config.warnings[userId]; changed = true; }
    }
    for (const userId of Object.keys(config.autoModStrikes)) {
        if (!Array.isArray(config.autoModStrikes[userId])) continue;
        keep(config.autoModStrikes, userId, (at) => now - at <= 30 * time.DAY);
        if (config.autoModStrikes[userId].length === 0) { delete config.autoModStrikes[userId]; changed = true; }
    }
    const year = new Date(now).getFullYear();
    for (const key of Object.keys(config.birthdayNotified)) {
        if (Number.parseInt(key, 10) < year - 1) { delete config.birthdayNotified[key]; changed = true; }
    }
    return changed;
}

// Serveurs quittés : la date est notée la première fois, les données sont supprimées 30 jours plus tard.
// Si le bot est réinvité avant, rien n'est perdu. Retourne la liste des serveurs supprimés.
function purgeLeftGuilds(now = Date.now()) {
    if (!client.isReady() || client.guilds.cache.size === 0) return []; // liste des serveurs pas fiable : on ne supprime rien
    if (!globalData.leftGuilds || typeof globalData.leftGuilds !== 'object') globalData.leftGuilds = {};
    const left = globalData.leftGuilds;
    let changed = false;
    for (const guildId of Object.keys(left)) if (client.guilds.cache.has(guildId)) { delete left[guildId]; changed = true; }

    const deleted = [];
    for (const guildId of listStoredGuildIds()) {
        if (client.guilds.cache.has(guildId)) continue;
        if (!left[guildId]) { left[guildId] = now; changed = true; continue; }
        if (now - left[guildId] <= RETENTION.leftGuildMs) continue;
        deleteGuildConfig(guildId);
        for (const [code, frequency] of Object.entries(globalData.interserveurs)) {
            frequency.channels = (frequency.channels || []).filter((channel) => channel.guildId !== guildId);
            if (frequency.channels.length === 0) delete globalData.interserveurs[code];
        }
        delete left[guildId];
        deleted.push(guildId);
        changed = true;
    }
    if (changed) saveGlobalData();
    if (deleted.length) logger.info('privacy', `Données de ${deleted.length} serveur(s) quitté(s) depuis plus de 30 jours supprimées`);
    return deleted;
}

function runRetention(now = Date.now()) {
    for (const guild of client.guilds.cache.values()) {
        if (pruneGuildData(getGuildConfig(guild.id), now)) saveGuildConfig(guild.id);
    }
    purgeLeftGuilds(now);
    // Permissions sauvegardées par k!depop : supprimées quand le salon n'existe plus depuis longtemps.
    if (client.isReady() && [...client.guilds.cache.values()].every((guild) => guild.available !== false)) {
        purgeOrphanBackups((channelId) => client.channels.cache.has(channelId), RETENTION.leftGuildMs, now);
    }
}

module.exports = {
    RETENTION, isOptedOut, setOptOut, exportUserData, eraseUserData, exportSiteData, eraseSiteData, flushSiteErasures, refreshSite,
    noteMemberLeft, pruneGuildData, purgeLeftGuilds, runRetention,
};
