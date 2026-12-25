'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection, WebhookClient } = require('discord.js');
const { fakeMessage } = require('./helpers');

let clock = Date.now();
Date.now = () => clock;
const advance = (ms) => { clock += ms; };

process.env.YOUTUBE_API_KEY = 'cle-de-test';
const BOT_OWNER = '999999999999999999';
process.env.BOT_OWNER_ID = BOT_OWNER;
const discordClient = require('../src/client');
discordClient.user = { id: '555555555555555555' };
const { handlePrefixCommand } = require('../src/prefix/dispatcher');
const { getGuildConfig } = require('../src/storage/guildConfig');
const { globalData } = require('../src/storage/globalData');
const youtube = require('../src/services/youtube');
const { exportSettings, importSettings, SETTINGS } = require('../src/services/configImport');
const { webhookUsername, relayMessage } = require('../src/services/interserveur');
const { checkTempRoles } = require('../src/services/tempRoles');
const confessions = require('../src/services/confessions');
const confessionUi = require('../src/interactions/confessions');
const bugreport = require('../src/commands/bugreport');
const { jobs, confessions: confessionSettings } = require('../src/config');

const run = async (content, options = {}) => {
    advance(60_000);
    const fake = fakeMessage(content, options);
    await handlePrefixCommand(fake.message, fake.member);
    return fake;
};
const text = (fake) => [...fake.sent, ...fake.dms].map((payload) => payload.content || payload.embeds?.map((embed) => JSON.stringify(embed.toJSON())).join(' ')).join('\n');

// ----- YouTube : quota -----

function mockYoutube(handler) {
    const calls = [];
    globalThis.fetch = async (url) => {
        const parsed = new URL(url);
        const endpoint = parsed.pathname.split('/').pop();
        calls.push({ endpoint, params: Object.fromEntries(parsed.searchParams) });
        const result = handler(endpoint, Object.fromEntries(parsed.searchParams));
        return { status: result.status || 200, ok: !result.error, json: async () => result.body };
    };
    return calls;
}
const CHANNEL = `UC${'a'.repeat(22)}`;

function youtubeGuild(id, sent) {
    const channel = { id: 'chan1', send: async (payload) => { sent.push(payload); } };
    const guild = { id, name: id, channels: { cache: new Collection([['chan1', channel]]) } };
    discordClient.guilds.cache.set(id, guild);
    Object.assign(getGuildConfig(id), { isPro: true, youtubeAlertChannelId: 'chan1', youtubeChannelId: CHANNEL, youtubeLive: false });
    return guild;
}

test('YouTube : 2 unités par vérification (playlistItems + videos), jamais la recherche à 100 unités', async () => {
    const sent = [];
    youtubeGuild('gy1', sent);
    let live = true;
    const calls = mockYoutube((endpoint) => {
        if (endpoint === 'playlistItems') return { body: { items: [{ contentDetails: { videoId: 'v1' } }, { contentDetails: { videoId: 'v2' } }] } };
        return { body: { items: [
            { id: 'v2', snippet: { title: 'Annoncé', channelTitle: 'Chaîne' }, liveStreamingDetails: { scheduledStartTime: '2026-01-01T00:00:00Z' } },
            { id: 'v1', snippet: { title: 'Mon direct', channelTitle: 'Chaîne', thumbnails: { high: { url: 'https://img/x.jpg' } } }, liveStreamingDetails: live ? { actualStartTime: '2026-01-01T00:00:00Z', concurrentViewers: '42' } : { actualStartTime: '2026-01-01T00:00:00Z', actualEndTime: '2026-01-01T01:00:00Z' } },
        ] } };
    });

    await youtube.checkYoutubeLive();
    assert.deepEqual(calls.map((call) => call.endpoint), ['playlistItems', 'videos']);
    assert.equal(calls[0].params.playlistId, `UU${'a'.repeat(22)}`); // "UC..." devient la playlist des vidéos "UU..."
    assert.equal(calls[1].params.id, 'v1,v2');
    assert.equal(sent.length, 1);
    const embed = sent[0].embeds[0].toJSON();
    assert.match(embed.description, /Mon direct/);
    assert.match(embed.description, /Spectateurs : 42/);
    assert.equal(getGuildConfig('gy1').youtubeLive, true);

    await youtube.checkYoutubeLive(); // même direct : pas de nouvelle alerte
    assert.equal(sent.length, 1);

    live = false;
    await youtube.checkYoutubeLive();
    assert.equal(getGuildConfig('gy1').youtubeLive, false);
    assert.equal(calls.every((call) => call.endpoint !== 'search'), true);
    discordClient.guilds.cache.delete('gy1');
});

test('YouTube : quota épuisé = pause d\'une heure sans insister, reprise ensuite ; chaîne sans vidéo = pas de live', async () => {
    const sent = [];
    youtubeGuild('gy2', sent);
    let exhausted = true;
    const calls = mockYoutube(() => (exhausted
        ? { error: true, status: 403, body: { error: { message: 'quota', errors: [{ reason: 'quotaExceeded' }] } } }
        : { error: true, status: 404, body: { error: { message: 'nope', errors: [{ reason: 'playlistNotFound' }] } } }));
    youtube.state.pausedUntil = 0;
    await youtube.checkYoutubeLive();
    assert.equal(calls.length, 1);
    assert.equal(youtube.state.pausedUntil > Date.now(), true);

    await youtube.checkYoutubeLive();
    await youtube.checkYoutubeLive();
    assert.equal(calls.length, 1); // en pause : aucune requête de plus

    advance(61 * 60 * 1000);
    exhausted = false;
    await youtube.checkYoutubeLive();
    assert.equal(calls.length, 2);
    assert.equal(getGuildConfig('gy2').youtubeLive, false);
    assert.equal(sent.length, 0);
    discordClient.guilds.cache.delete('gy2');
});

test('YouTube : intervalle 5 min = 576 unités par jour et par chaîne (avant : 7 200)', () => {
    assert.equal(jobs.youtube, 5 * 60 * 1000);
    assert.equal(Math.floor(24 * 60 * 60 * 1000 / jobs.youtube) * 2, 576);
    assert.equal(youtube.DAILY_BUDGET < 10000, true);
});

// ----- Import / export de configuration -----

function configGuild() {
    const channels = new Collection([
        ['100000000000000001', { id: '100000000000000001', isTextBased: () => true, isThread: () => false, isVoiceBased: () => false }],
        ['100000000000000002', { id: '100000000000000002', isTextBased: () => true, isThread: () => false, isVoiceBased: () => true }],
        ['100000000000000003', { id: '100000000000000003', isTextBased: () => false, isThread: () => false, isVoiceBased: () => false }],
    ]);
    const roles = new Collection([
        ['200000000000000001', { id: '200000000000000001', managed: false }],
        ['200000000000000002', { id: '200000000000000002', managed: true }],
        ['g1', { id: 'g1', managed: false }],
    ]);
    return { id: 'g1', channels: { cache: channels }, roles: { cache: roles } };
}
const reasonOf = (result, key) => result.refused.find((entry) => entry.key === key)?.reason;

test('export : les réglages seulement, jamais l\'historique, les données de membres, le statut Pro ni les rôles à accès total', () => {
    const config = getGuildConfig('gcfg');
    Object.assign(config, { isPro: true, commandRoleIds: ['200000000000000001'], warnings: { x: [1] }, modLogs: [{ a: 1 }], auditLog: [{ b: 2 }], coins: { x: 5 }, bannedWords: ['abc'], antiSpam: false });
    const exported = exportSettings(config);
    for (const secret of ['isPro', 'commandRoleIds', 'warnings', 'modLogs', 'auditLog', 'coins', 'tempRoles', 'casesCount', 'messageCount', 'raidLock']) assert.equal(secret in exported, false, secret);
    assert.deepEqual(exported.bannedWords, ['abc']);
    assert.equal(exported.antiSpam, false);
    assert.equal(exported.rules.channelId, undefined); // état du message publié : pas un réglage
    assert.deepEqual(Object.keys(exported).sort(), Object.keys(SETTINGS).sort());
});

test('import : salons et rôles contrôlés sur CE serveur, droits réservés ignorés, valeurs fausses refusées une par une', () => {
    const guild = configGuild();
    const config = getGuildConfig('gimp');
    config.isPro = false;
    const result = importSettings({
        isPro: true, commandRoleIds: ['200000000000000001'], auditLog: [{ forged: true }], modLogs: [{ forged: true }], casesCount: 999, warnings: { u: [1] }, raidLock: { x: 1 },
        logChannelId: '100000000000000001',          // ok
        startupChannelId: '100000000000000002',      // salon vocal : refusé
        suggestionChannelId: '999999999999999999',   // inconnu ici : refusé
        birthdayChannelId: 'pas-un-id',
        autoRoleIds: ['200000000000000001', '200000000000000002', 'g1', 'inconnu', '200000000000000001'],
        antiSpam: 'oui',
        warnExpireDays: 10_000,
        prefix: 'ab',
        embedColor: '#12abEF',
        welcomeMessage: 'x'.repeat(1001),
        bannedWords: ['Concert*', 'a', 'con', 'con', 42, null, 'x'.repeat(60)],
        escalation: [{ warns: 5, action: 'kick' }, { warns: 3, action: 'mute', minutes: 30 }, { warns: 3, action: 'ban' }, { warns: 0, action: 'ban' }, { warns: 4, action: 'fusee' }, 'n\'importe quoi'],
        antiRaid: { enabled: true, joinThreshold: 1, joinWindowSec: 10 },
        twitchAlertPing: 'everyone',
        youtubeAlertPing: '200000000000000002',
        levelRoles: { 5: '200000000000000001', 0: '200000000000000001', abc: '200000000000000001', 7: '200000000000000002' },
        rules: { title: 'Nouveau', text: 'Texte', roleId: '200000000000000001', channelId: '100000000000000001', messageId: '5' },
        inconnu: 1,
    }, guild, config);

    assert.equal(config.isPro, false);
    assert.deepEqual(config.commandRoleIds, []);
    assert.deepEqual(config.auditLog, []);
    assert.equal(config.casesCount, 0);
    assert.deepEqual(result.ignored.sort(), ['auditLog', 'casesCount', 'commandRoleIds', 'inconnu', 'isPro', 'modLogs', 'raidLock', 'warnings'].sort());

    assert.equal(config.logChannelId, '100000000000000001');
    assert.equal(config.startupChannelId, null);
    assert.match(reasonOf(result, 'startupChannelId'), /textuel introuvable/);
    assert.match(reasonOf(result, 'suggestionChannelId'), /introuvable sur ce serveur/);
    assert.match(reasonOf(result, 'birthdayChannelId'), /invalide/);
    assert.deepEqual(config.autoRoleIds, ['200000000000000001']); // géré, @everyone, inconnu et doublon écartés
    assert.equal(config.antiSpam, true);
    assert.match(reasonOf(result, 'antiSpam'), /vrai ou faux/);
    assert.match(reasonOf(result, 'warnExpireDays'), /entre 0 et 365/);
    assert.equal(config.prefix, null);
    assert.equal(reasonOf(result, 'prefix'), 'préfixe refusé');
    assert.equal(config.embedColor, '#12abEF');
    assert.match(reasonOf(result, 'welcomeMessage'), /trop long/);
    assert.deepEqual(config.bannedWords, ['concert*', 'con']);
    assert.deepEqual(config.escalation, [{ warns: 3, action: 'mute', minutes: 30 }, { warns: 5, action: 'kick' }]);
    assert.match(reasonOf(result, 'antiRaid'), /joinThreshold/);
    assert.equal(config.antiRaid.enabled, false);
    assert.equal(config.twitchAlertPing, 'everyone');
    assert.equal(config.youtubeAlertPing, 'none'); // rôle géré : refusé
    assert.deepEqual(config.levelRoles, { 5: '200000000000000001' });
    assert.equal(config.rules.title, 'Nouveau');
    assert.equal(config.rules.roleId, '200000000000000001');
    assert.equal(config.rules.channelId, null); // le message publié ne s'importe pas
    assert.equal(config.rules.messageId, null);
});

test('import : ancien export à plat accepté, pollution de prototype sans effet, état des alertes remis à zéro, rien d\'autre qu\'un objet', () => {
    const guild = configGuild();
    const config = getGuildConfig('gimp2');
    config.twitchLive = true;
    config.youtubeLive = true;
    config.youtubeLastVideoId = 'v';
    const polluted = JSON.parse('{"__proto__": {"hacked": true}, "twitchUsername": "nouveau_nom", "youtubeChannelId": "UC' + 'b'.repeat(22) + '", "settings": 5}');
    const result = importSettings(polluted, guild, config);
    assert.equal({}.hacked, undefined);
    assert.equal(config.twitchUsername, 'nouveau_nom');
    assert.equal(config.twitchLive, false);
    assert.equal(config.youtubeLive, false);
    assert.equal(config.youtubeLastVideoId, null);
    assert.equal(result.applied.includes('twitchUsername'), true);

    const wrapped = importSettings({ kernel: 1, settings: { antiSpam: false } }, guild, config);
    assert.deepEqual(wrapped.applied, ['antiSpam']);
    assert.equal(config.antiSpam, false);
    for (const bad of [null, [], 'texte', 12]) assert.throws(() => importSettings(bad, guild, config), /JSON invalide/);
});

test('k!config : réservé Pro et administrateur, fichier seulement depuis Discord, export sans données de membres', async () => {
    const config = getGuildConfig('g1');
    config.isPro = true;
    config.warnings = { u: [{ reason: 'x' }] };
    const exported = await run('k!config exporter', { permissions: ['Administrator'] });
    const body = JSON.parse(exported.dms[0].files[0].attachment.toString('utf8'));
    assert.equal(body.kernel, 1);
    assert.equal('warnings' in body.settings, false);
    assert.equal('isPro' in body.settings, false);

    const outside = await run('k!config importer', { permissions: ['Administrator'], attachments: [{ name: 'c.json', size: 100, url: 'https://evil.example/c.json' }] });
    assert.match(text(outside), /directement dans Discord/);

    globalThis.fetch = async () => ({ status: 200, ok: true, json: async () => ({ kernel: 1, settings: { antiSpam: false, commandRoleIds: ['x'], isPro: false } }) });
    const imported = await run('k!config importer', { permissions: ['Administrator'], attachments: [{ name: 'c.json', size: 100, url: 'https://cdn.discordapp.com/attachments/1/2/c.json' }] });
    assert.match(text(imported), /1\*\* réglage\(s\) appliqué\(s\)/);
    assert.match(text(imported), /Ignorés.*commandRoleIds.*isPro/s);
    assert.equal(getGuildConfig('g1').antiSpam, false);
    assert.equal(getGuildConfig('g1').isPro, true);
    assert.match(text(await run('k!config importer', { permissions: ['Administrator'], attachments: [{ name: 'c.txt', size: 100, url: 'https://cdn.discordapp.com/x' }] })), /\.json/);
    assert.match(text(await run('k!config exporter')), /Admin requis|Permission/);
});

// ----- Interserveur -----

test('interserveur : un pseudo ou un serveur contenant "discord" est relayé (nom modifié), nom refusé = nouvel essai avec "Membre"', async () => {
    assert.equal(webhookUsername('Bob', 'Mon Serveur'), 'Bob - Mon Serveur');
    assert.equal(webhookUsername('DiscordFan', 'Discord FR'), 'D1scordFan - D1scord FR');
    assert.equal(webhookUsername('xCLYDEx', 'S'), 'xC1YDEx - S');
    assert.equal(webhookUsername('dIsCoRd', 'dISCORDdiscord'), 'd1sCoRd - d1SCORDd1scord');
    assert.equal(webhookUsername('Dis\u200bcord\nX', 'S'), 'D1scordX - S');
    assert.equal(webhookUsername('', ''), 'Membre');
    assert.equal(webhookUsername('x'.repeat(200), 'y').length <= 80, true);
    for (const name of ['discord', 'DISCORD', 'clyde', 'a discord b'].map((n) => webhookUsername(n, 'S'))) assert.equal(/discord|clyde/i.test(name), false, name);

    globalData.interserveurs.abc = { channels: [{ channelId: 'c-src', webhookId: '1', webhookToken: 't' }, { channelId: 'c-dst', webhookId: '2', webhookToken: 't' }] };
    const original = WebhookClient.prototype.send;
    const payloads = [];
    let refuseOnce = false;
    WebhookClient.prototype.send = async function send(payload) {
        payloads.push(payload.username);
        if (refuseOnce && payload.username !== 'Membre') { refuseOnce = false; throw Object.assign(new Error('Invalid Form Body username: nom interdit'), { code: 50035 }); }
        return {};
    };
    try {
        const message = { content: 'salut', channel: { id: 'c-src' }, guild: { name: 'Discord France' }, author: { username: 'MonDiscord', displayAvatarURL: () => 'https://x/a.png' }, attachments: new Map() };
        await relayMessage(message);
        assert.deepEqual(payloads, ['MonD1scord - D1scord France']);
        refuseOnce = true;
        await relayMessage(message);
        assert.deepEqual(payloads.slice(1), ['MonD1scord - D1scord France', 'Membre']);
    } finally {
        WebhookClient.prototype.send = original;
        delete globalData.interserveurs.abc;
    }
});

// ----- Rôles temporaires -----

test('rôles temporaires : retirés à 20 secondes près (avant : jusqu\'à 10 minutes de retard) ; k!temprole accepte les minutes', async () => {
    assert.equal(jobs.tempRoles <= 30_000, true);
    const removed = [];
    const member = { roles: { remove: async (roleId) => { removed.push(roleId); } } };
    const guild = { id: 'gtr', name: 'S', members: { fetch: async () => member } };
    discordClient.guilds.cache.set('gtr', guild);
    getGuildConfig('gtr').tempRoles = [{ userId: 'u1', roleId: 'r1', guildId: 'gtr', expiresAt: Date.now() + 25_000 }];
    await checkTempRoles();
    assert.deepEqual(removed, []);
    advance(26_000);
    await checkTempRoles();
    assert.deepEqual(removed, ['r1']);
    assert.equal(getGuildConfig('gtr').tempRoles.length, 0);
    discordClient.guilds.cache.delete('gtr');

    const role = { id: '222222222222222222', name: 'VIP', position: 1, editable: true, managed: false, toString: () => '<@&222222222222222222>' };
    const manager = { permissions: ['ManageRoles'], roles: [role], ownerId: 'x' };
    const refused = await run('k!temprole <@123456789012345678> <@&222222222222222222> 0', manager);
    assert.match(text(refused), /au moins 1 minute|Membre introuvable|introuvable/);
});

// ----- Confessions -----

test('confessions : liens, invitations et mots interdits (mot entier) refusés ; texte vide refusé', () => {
    const config = { bannedWords: ['con'] };
    assert.equal(confessions.checkText('Je suis allé au concert hier', config), null);
    assert.match(confessions.checkText('regarde https://exemple.fr', config), /liens ne sont pas autorisés/);
    assert.match(confessions.checkText('rejoins discord.gg/abc', config), /invitations Discord/);
    assert.match(confessions.checkText('t\'es con', config), /mot interdit/);
    assert.match(confessions.checkText('   ', config), /vide/);
});

test('confessions : délai aléatoire avant publication, 3 en attente au maximum par personne, auteur gardé, rien publié avant l\'heure', async () => {
    const config = getGuildConfig('gcf');
    config.confessionChannelId = 'chan-c';
    const posts = [];
    const thread = { id: 'th1', send: async (payload) => { posts.push({ thread: true, payload }); return { id: `r${posts.length}`, edit: async () => {} }; } };
    const channel = {
        id: 'chan-c',
        send: async (payload) => { posts.push({ payload }); return { id: 'm1', startThread: async () => thread }; },
    };
    const guild = { id: 'gcf', name: 'Serveur C', channels: { cache: new Collection([['chan-c', channel], ['th1', thread]]), fetch: async (id) => (id === 'th1' ? thread : channel) } };
    discordClient.guilds.cache.set('gcf', guild);
    const dms = [];
    discordClient.users = { fetch: async (id) => ({ id, send: async (payload) => { dms.push({ id, payload }); } }) };

    const first = confessions.enqueue(config, { kind: 'confession', authorId: 'auteur-secret-1', text: 'ma confession' });
    const delay = first.item.publishAt - Date.now();
    assert.equal(delay >= confessionSettings.delayMinMs && delay <= confessionSettings.delayMaxMs, true);
    assert.equal(first.delay, '2 à 10 minute(s)');
    assert.ok(confessions.enqueue(config, { kind: 'confession', authorId: 'auteur-secret-1', text: 'deux' }));
    assert.ok(confessions.enqueue(config, { kind: 'confession', authorId: 'auteur-secret-1', text: 'trois' }));
    assert.equal(confessions.enqueue(config, { kind: 'confession', authorId: 'auteur-secret-1', text: 'quatre' }), null);
    assert.ok(confessions.enqueue(config, { kind: 'confession', authorId: 'a2', text: 'autre membre' }));

    await confessions.publishDueConfessions();
    assert.equal(posts.length, 0); // trop tôt : rien n'est publié

    advance(confessionSettings.delayMaxMs + 1000);
    await confessions.publishDueConfessions();
    const published = posts.filter((post) => !post.thread);
    assert.equal(published.length, 4);
    assert.equal(config.pendingConfessions.length, 0);
    const record = config.confessions[first.item.id];
    assert.deepEqual([record.authorId, record.content, record.threadId], ['auteur-secret-1', 'ma confession', 'th1']); // l'auteur est bien gardé
    assert.equal(JSON.stringify(published[0].payload).includes('auteur-secret-1'), false); // mais jamais montré (identifiant long et unique : un identifiant court pouvait apparaître par hasard dans le code aléatoire du bouton)

    // réponse anonyme dans le fil
    const reply = confessions.enqueue(config, { kind: 'reply', authorId: 'a3', text: 'ma réponse', confId: first.item.id });
    assert.equal(reply.delay, '1 à 3 minute(s)');
    advance(confessionSettings.replyDelayMaxMs + 1000);
    await confessions.publishDueConfessions();
    const threadPosts = posts.filter((post) => post.thread && /Anonyme #1/.test(post.payload.content || ''));
    assert.equal(threadPosts.length, 1);
    assert.equal(record.anonMap.a3, 1);

    // salon supprimé entre-temps : l'auteur est prévenu en message privé, rien de perdu en silence
    config.confessionChannelId = null;
    confessions.enqueue(config, { kind: 'confession', authorId: 'a9', text: 'perdue' });
    advance(confessionSettings.delayMaxMs + 1000);
    await confessions.publishDueConfessions();
    assert.equal(dms.length, 1);
    assert.match(dms[0].payload, /n'a pas pu être publié.*Serveur C/);
    discordClient.guilds.cache.delete('gcf');
});

function modalInteraction(customId, value, config) {
    const replies = [];
    const interaction = {
        customId, user: { id: 'u-conf' }, guild: { channels: { cache: new Collection([['chan-c', {}]]) } },
        isButton: () => false, isModalSubmit: () => true,
        fields: { getTextInputValue: () => value },
        reply: async (payload) => { replies.push(payload); },
    };
    return { interaction, replies, config };
}

test('confessions : le formulaire dit que l\'auteur est enregistré et annonce le délai ; liens refusés', async () => {
    const config = getGuildConfig('gcf2');
    config.confessionChannelId = 'chan-c';
    const ok = modalInteraction('modal_confession', 'ma vraie confession', config);
    assert.equal(await confessionUi.handle(ok.interaction, config, () => {}), true);
    assert.match(ok.replies[0].content, /délai aléatoire de 2 à 10 minute/);
    assert.match(ok.replies[0].content, /Le bot garde pourtant ton identifiant/);
    assert.equal(config.pendingConfessions.length, 1);
    assert.equal(config.pendingConfessions[0].authorId, 'u-conf');

    const link = modalInteraction('modal_confession', 'va voir https://exemple.fr', config);
    await confessionUi.handle(link.interaction, config, () => {});
    assert.match(link.replies[0].content, /liens ne sont pas autorisés/);
    assert.equal(config.pendingConfessions.length, 1);

    getGuildConfig('g1').confessionChannelId = 'chan-c';
    const panel = await run('k!confession');
    assert.match(text(panel), /garde pourtant ton identifiant/);
});

// ----- Bug report -----

function bugInteraction({ guild, bugChannel = null, ownerDm = true, userId = 'rep-1', now = 0 }) {
    const log = { channelPosts: 0, ownerDms: 0, adminDms: 0, replies: [] };
    const owner = { send: async () => { if (!ownerDm) throw new Error('DM fermés'); log.ownerDms++; } };
    const admin = { user: { bot: false }, permissions: { has: () => true }, send: async () => { log.adminDms++; } };
    const config = getGuildConfig(guild);
    config.bugReportChannelId = bugChannel ? 'chan-bug' : null;
    const interaction = {
        user: { id: userId, tag: 'rep#1', displayAvatarURL: () => 'https://x/a.png', toString: () => '<@rep-1>' },
        guild: {
            id: guild, name: 'Serveur B', fetchOwner: async () => owner,
            members: { cache: new Collection([['adm', admin]]) },
            channels: { cache: new Collection(bugChannel ? [['chan-bug', { send: async () => { if (bugChannel === 'broken') throw new Error('perms'); log.channelPosts++; } }]] : []) },
        },
        client: { users: { fetch: async () => owner } },
        options: { getString: (name) => (name === 'description' ? 'le bouton ne répond pas' : null) },
        reply: async (payload) => { log.replies.push(payload); },
    };
    void now;
    return { interaction, log };
}
const bugText = (log) => log.replies.map((payload) => payload.content || payload.embeds?.map((embed) => embed.toJSON().description).join(' ')).join(' ');

test('k!bugreport : salon dédié si configuré ; sinon UN message privé au propriétaire (jamais aux administrateurs) ; réponse honnête', async () => {
    advance(120_000);
    const withChannel = bugInteraction({ guild: 'gbr1', bugChannel: true, userId: 'r1' });
    await bugreport.execute(withChannel.interaction);
    assert.deepEqual([withChannel.log.channelPosts, withChannel.log.ownerDms, withChannel.log.adminDms], [1, 0, 0]);
    assert.match(bugText(withChannel.log), /transmis à les administrateurs \(salon des bug reports\)/);

    const noChannel = bugInteraction({ guild: 'gbr2', userId: 'r2' });
    await bugreport.execute(noChannel.interaction);
    assert.deepEqual([noChannel.log.ownerDms, noChannel.log.adminDms], [1, 0]);
    assert.match(bugText(noChannel.log), /transmis à le propriétaire du serveur/);

    const broken = bugInteraction({ guild: 'gbr3', bugChannel: 'broken', userId: 'r3' });
    await bugreport.execute(broken.interaction);
    assert.deepEqual([broken.log.ownerDms, broken.log.adminDms], [1, 0]); // salon inutilisable : repli sur le propriétaire

    const nobody = bugInteraction({ guild: 'gbr4', ownerDm: false, userId: 'r4' });
    await bugreport.execute(nobody.interaction);
    assert.deepEqual([nobody.log.ownerDms, nobody.log.adminDms], [0, 0]);
    assert.match(bugText(nobody.log), /Je n'ai pas pu transmettre ton rapport/);
    assert.equal(/transmis à/.test(bugText(nobody.log)), false); // plus de faux "transmis"

    const again = bugInteraction({ guild: 'gbr5', userId: 'r2' }); // même membre, moins d'une minute
    await bugreport.execute(again.interaction);
    assert.match(bugText(again.log), /patienter/);
});
