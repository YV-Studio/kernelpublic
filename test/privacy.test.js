'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fakeMessage, USER_ID } = require('./helpers');
process.env.BOT_OWNER_ID = '999999999999999999';

const client = require('../src/client');
const { paths } = require('../src/config');
const privacy = require('../src/services/privacy');
const blacklist = require('../src/services/blacklist');
const confirm = require('../src/interactions/confirm');
const { handlePrefixCommand } = require('../src/prefix/dispatcher');
const { getGuildConfig, flushAllGuildConfigs } = require('../src/storage/guildConfig');
const { globalData } = require('../src/storage/globalData');
const { applyAction } = require('../src/services/bridge/actions');
const { createBridge } = require('../src/services/bridge');
const { grantChatXp } = require('../src/services/levels');
const encryption = require('../src/storage/encryption');

const ME = USER_ID;
const OTHER = '222222222222222229';
const DAY = 86400_000;
const file = (id) => path.join(paths.guildData, `${id}.json`);

function fill(guildId) {
    const config = getGuildConfig(guildId);
    const both = (a, b) => ({ [ME]: a, [OTHER]: b });
    Object.assign(config, {
        messageCount: both(5, 6), voiceTime: both(50, 60), levelXp: both(500, 600), lastLevelMessageXp: both(1, 2), coins: both(10, 20),
        lastDaily: both(1, 2), routeProgress: both(1, 2), birthdays: both('01/02', '03/04'), birthdayNotified: { [`2026-${ME}`]: true, [`2026-${OTHER}`]: true },
        warnings: { [ME]: [{ reason: 'spam', timestamp: Date.now(), moderator: 'modo-secret#1', case: 1 }] },
        modLogs: [{ case: 1, type: 'warn', userId: ME, moderatorId: OTHER, reason: 'spam', timestamp: Date.now() }],
        pendingConfessions: [{ id: 'p', authorId: ME, text: 'attente' }],
        confessions: { c1: { authorId: ME, content: 'mon secret', createdAt: Date.now(), likes: [OTHER], anonMap: {}, anonMessages: { m: { authorId: OTHER, content: 'secret de l\'autre', createdAt: 1 } } }, c2: { authorId: OTHER, content: 'autre confession', createdAt: Date.now(), likes: [ME, OTHER], anonMap: both(1, 2), anonMessages: { m2: { authorId: ME, content: 'ma réponse', createdAt: 1 } } } },
        suggestionVotes: { s: { for: [ME, OTHER], against: [] } },
        polls: [{ messageId: 'x', creatorId: ME, creatorTag: 'testeur#0', question: 'Q', choices: ['a', 'b'], votes: both(0, 1) }],
        giveaways: [{ messageId: 'g', hostedBy: ME, prize: 'lot', participants: [ME, OTHER], winners: [ME], ended: true, endsAt: 1 }],
        reminders: [{ id: '1', userId: ME, message: 'pain' }, { id: '2', userId: OTHER, message: 'lait' }],
        routeState: { count: 3, lastUserId: ME, record: 3 },
    });
    config.tempVoice.profiles = both({ slots: 1 }, { slots: 2 });
    return config;
}

test('export : toutes mes données, rien sur les autres (ni leurs textes, ni l\'identité du modérateur)', () => {
    fill('p1');
    const text = JSON.stringify(privacy.exportUserData(ME));
    for (const expected of ['mon secret', 'ma réponse', 'attente', 'pain', 'spam', '01/02', '"XP":500']) assert.ok(text.includes(expected), expected);
    for (const hidden of [OTHER, 'autre confession', 'secret de l', 'lait', '03/04', 'modo-secret']) assert.ok(!text.includes(hidden), hidden);
});

test('suppression : tout ce qui est à moi part, ce qui est aux autres reste, la copie .bak aussi disparaît', () => {
    const config = fill('p2');
    flushAllGuildConfigs();
    fs.writeFileSync(`${file('p2')}.bak`, JSON.stringify({ messageCount: { [ME]: 5 } }));
    globalData.dmReminders = [{ id: 'a', userId: ME, message: 'x' }, { id: 'b', userId: OTHER, message: 'y' }];

    const result = privacy.eraseUserData(ME);
    assert.ok(result.guildIds.includes('p2'));
    assert.ok(result.kept.some((line) => /sanctions/.test(line)));

    const saved = JSON.parse(fs.readFileSync(file('p2'), 'utf8'));
    assert.equal(saved.warnings[ME].length, 1);
    assert.equal(saved.modLogs.length, 1);
    delete saved.warnings;
    delete saved.modLogs;
    assert.ok(!JSON.stringify(saved).includes(ME), 'mon identifiant ne reste que dans les sanctions');
    assert.ok(!JSON.stringify(saved).includes('testeur#0'));
    for (const key of ['messageCount', 'voiceTime', 'levelXp', 'coins', 'birthdays']) assert.ok(OTHER in saved[key], key);
    assert.deepEqual(saved.confessions.c2.likes, [OTHER]);
    assert.equal(saved.reminders.length, 1);
    assert.equal(fs.existsSync(`${file('p2')}.bak`), false);
    assert.deepEqual(globalData.dmReminders.map((entry) => entry.id), ['b']);
    assert.equal(config.polls[0].creatorTag, 'un membre');
});

test('refus du suivi : plus d\'XP ; accepter le rétablit', async () => {
    const config = getGuildConfig('p3');
    const member = { id: ME, guild: { roles: { cache: new Map() } }, roles: { cache: new Map() } };
    privacy.setOptOut(ME, true);
    await grantChatXp(config, member);
    assert.equal(config.levelXp[ME], undefined);
    privacy.setOptOut(ME, false);
    await grantChatXp(config, member);
    assert.ok(config.levelXp[ME] > 0);
});

test('k!donnees en message privé : export en fichier, suppression seulement après confirmation', async () => {
    fill('p4');
    const asked = fakeMessage('k!donnees exporter', { dm: true });
    await handlePrefixCommand(asked.message, null);
    const reply = asked.sent.at(-1);
    assert.ok(reply.files[0].attachment.toString('utf8').includes('mon secret'));

    const erase = fakeMessage('k!donnees supprimer', { dm: true });
    await handlePrefixCommand(erase.message, null);
    assert.ok(getGuildConfig('p4').messageCount[ME], 'rien n\'est supprimé avant la confirmation');
    const customId = erase.sent[0].components[0].components[0].data.custom_id;
    const click = (userId) => ({ isButton: () => true, customId, user: { id: userId }, replies: [], reply(p) { this.replies.push(p); }, update: async () => {} });
    assert.equal(confirm.isAlwaysAllowed(click(ME)), true);
    await confirm.handle(click(OTHER));
    assert.ok(getGuildConfig('p4').messageCount[ME], 'une autre personne ne peut pas confirmer');
    await confirm.handle(click(ME));
    assert.equal(getGuildConfig('p4').messageCount[ME], undefined);
    assert.match(erase.sent[0].content, /supprimées/);
});

test('sur un serveur, la réponse part en message privé, jamais dans le salon', async () => {
    const asked = fakeMessage('k!donnees supprimer');
    await handlePrefixCommand(asked.message, asked.member);
    assert.equal(asked.dms.length, 1);
    assert.ok(asked.sent.every((entry) => !entry.embeds));
});

test('personne exclue du bot : k!donnees marche, le reste non, avec la raison et le recours', async () => {
    blacklist.addUser(ME, { reason: 'insultes' });
    try {
        const allowed = fakeMessage('k!donnees voir', { dm: true });
        await handlePrefixCommand(allowed.message, null);
        assert.match(allowed.sent[0].embeds[0].data.title, /données/);
        const refused = fakeMessage('k!status', { dm: true });
        await handlePrefixCommand(refused.message, null);
        assert.match(refused.sent[0].content, /insultes[\s\S]*contester/);
        assert.equal(privacy.exportUserData(ME).global.exclusionDuBot.raison, 'insultes');
    } finally {
        blacklist.removeUser(ME);
    }
});

test('conservation : membre parti depuis plus de 90 jours, sanctions de plus de 3 ans, journal de plus d\'un an', () => {
    const now = Date.now();
    const config = fill('p5');
    config.leftMembers = { [ME]: now - 91 * DAY, [OTHER]: now - 10 * DAY };
    config.warnings[ME] = [{ timestamp: now - 4 * 365 * DAY }, { timestamp: now - DAY }];
    config.warnings[OTHER] = [{ timestamp: now - 4 * 365 * DAY }];
    config.modLogs = [{ userId: ME, timestamp: now - 4 * 365 * DAY }, { userId: ME, timestamp: now }];
    config.auditLog = [{ userId: ME, at: now - 400 * DAY }, { userId: ME, at: now }];
    assert.equal(privacy.pruneGuildData(config, now), true);
    assert.equal(config.messageCount[ME], undefined);
    assert.equal(config.messageCount[OTHER], 6);
    assert.equal(config.warnings[ME].length, 1);
    assert.equal(config.warnings[OTHER], undefined);
    assert.equal(config.modLogs.length, 1);
    assert.equal(config.auditLog.length, 1);
    assert.equal(privacy.pruneGuildData(config, now), false);
});

test('serveur quitté : données supprimées après 30 jours, jamais avant, ni si la liste des serveurs n\'est pas fiable', () => {
    const ready = client.isReady;
    const now = Date.now();
    getGuildConfig('kept');
    getGuildConfig('gone');
    flushAllGuildConfigs();
    fs.writeFileSync(`${file('gone')}.bak`, '{}');
    try {
        client.isReady = () => true;
        assert.deepEqual(privacy.purgeLeftGuilds(now), [], 'aucun serveur connu : on ne touche à rien');
        assert.equal(globalData.leftGuilds?.gone, undefined);
        client.guilds.cache.set('kept', { id: 'kept', name: 'kept' });
        assert.deepEqual(privacy.purgeLeftGuilds(now), []);
        assert.deepEqual(privacy.purgeLeftGuilds(now + 29 * DAY), []);
        assert.ok(fs.existsSync(file('gone')));
        assert.ok(privacy.purgeLeftGuilds(now + 31 * DAY).includes('gone'));
        assert.equal(fs.existsSync(file('gone')), false);
        assert.equal(fs.existsSync(`${file('gone')}.bak`), false);
        assert.ok(fs.existsSync(file('kept')));
    } finally {
        client.isReady = ready;
        client.guilds.cache.delete('kept');
    }
});

test('site : une demande ne porte que sur la personne connectée ; action inconnue refusée', async () => {
    fill('p6');
    const act = (value, userId = ME) => applyAction(client, { id: 1, guildId: '0', userId, field: 'privacy', value });
    assert.equal((await act('export')).data.identifiantDiscord, ME);
    assert.equal((await act('optout')).data.optedOut, true);
    assert.equal((await act('optin')).data.optedOut, false);
    const erased = await act('erase');
    assert.ok(erased.guildIds.includes('p6'));
    assert.equal(getGuildConfig('p6').messageCount[OTHER], 6);
    assert.equal((await act('autre')).ok, false);
    assert.equal((await act('export', 'x')).ok, false);
});

test('site : les gros exports ne partent pas tous dans la même requête', async () => {
    const sent = [];
    const fakeClient = { isReady: () => true, ws: { ping: 1 }, guilds: { cache: new Map() } };
    const bridge = createBridge({
        discordClient: fakeClient, settings: { url: 'https://site.test', secret: 'x'.repeat(32), waitSeconds: 0 },
        fetchImpl: async (url, options) => { sent.push(JSON.parse(options.body)); return { ok: true, status: 200, text: async () => '{"ok":true,"actions":[]}' }; },
    });
    for (let id = 1; id <= 3; id++) bridge.pendingAcks.push({ id, ok: true, privacy: true, data: 'x'.repeat(1_400_000) });
    for (let i = 0; i < 3; i++) await bridge.sync();
    assert.deepEqual(sent.map((body) => body.acks.map((ack) => ack.id)), [[1], [2], [3]]);
});

test('chiffrement facultatif : illisible sans la clé, jamais écrasé si la clé est fausse', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kernel-enc-'));
    fs.mkdirSync(path.join(dir, 'guild_data'));
    const target = path.join(dir, 'guild_data', '1.json');
    fs.writeFileSync(target, '{"secret":"bonjour"}');
    try {
        assert.equal(encryption.prepareStorage(dir), 0);
        process.env.DATA_ENCRYPTION_KEY = 'a'.repeat(64);
        assert.equal(encryption.prepareStorage(dir), 1);
        const stored = fs.readFileSync(target, 'utf8');
        assert.ok(!stored.includes('bonjour'));
        const { readJsonSafe } = require('../src/storage/atomicFile');
        assert.deepEqual(readJsonSafe(target, () => ({})), { secret: 'bonjour' });
        for (const wrong of ['b'.repeat(64), '', 'trop-court']) {
            process.env.DATA_ENCRYPTION_KEY = wrong;
            assert.throws(() => encryption.prepareStorage(dir));
            assert.throws(() => readJsonSafe(target, () => ({})));
            assert.equal(fs.readFileSync(target, 'utf8'), stored);
        }
    } finally {
        delete process.env.DATA_ENCRYPTION_KEY;
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
