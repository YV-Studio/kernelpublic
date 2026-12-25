'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection } = require('discord.js');
const { fakeMessage } = require('./helpers');

const OWNER = '123456789012345678';
process.env.BOT_OWNER_ID = OWNER;
let clock = Date.now();
Date.now = () => clock;
const advance = (ms) => { clock += ms; };

const discordClient = require('../src/client');
discordClient.user = { id: '555555555555555555', username: 'KernelBot' };
const { handlePrefixCommand } = require('../src/prefix/dispatcher');
const blacklist = require('../src/services/blacklist');
const { applyAction } = require('../src/services/bridge/actions');
const { createBridge } = require('../src/services/bridge');
const { leaveIfBlacklisted } = require('../src/events/guildCreate');
const { relayMessage } = require('../src/services/interserveur');
const { globalData } = require('../src/storage/globalData');
const { WebhookClient } = require('discord.js');

const U1 = '100000000000000001';
const G1 = '800000000000000001';
const G2 = '800000000000000002';

const run = async (content, options = {}) => {
    advance(60_000);
    const fake = fakeMessage(content, options);
    const handled = await handlePrefixCommand(fake.message, fake.member);
    return { handled, ...fake };
};

function fakeGuild(id, name, left, dms) {
    return {
        id, name, ownerId: 'srvowner', memberCount: 10, joinedTimestamp: 1,
        client: { user: { username: 'KernelBot' } },
        fetchOwner: async () => ({ send: async (text) => { dms.push(text); } }),
        leave: async () => { left.push(id); },
    };
}
const action = (field, guildId, userId, value) => ({ id: 1, field, guildId, userId, value: JSON.stringify(value || {}) });

test('blacklist : membres et serveurs, le propriétaire du bot est intouchable, listes bornées', () => {
    assert.equal(blacklist.isUserBlacklisted(U1), false);
    assert.equal(blacklist.addUser(U1, { reason: 'abus' }), null);
    assert.equal(blacklist.isUserBlacklisted(U1), true);
    assert.equal(blacklist.addUser(OWNER), 'Tu ne peux pas te blacklister toi-même.');
    assert.equal(blacklist.isUserBlacklisted(OWNER), false);
    assert.equal(blacklist.addGuild(G1, { name: 'Mauvais serveur', reason: 'spam' }), null);
    assert.equal(blacklist.isGuildBlacklisted(G1), true);
    const snap = blacklist.snapshot();
    assert.deepEqual(snap.users.map((u) => [u.id, u.reason]), [[U1, 'abus']]);
    assert.deepEqual(snap.guilds.map((g) => [g.id, g.name]), [[G1, 'Mauvais serveur']]);
    assert.equal(blacklist.removeUser(U1), true);
    assert.equal(blacklist.removeUser(U1), false);
    assert.equal(blacklist.removeGuild(G1), true);
    assert.equal(blacklist.removeGuild(G1), false);
    blacklist.addUser(U1, { reason: 'x'.repeat(500) });
    assert.equal(blacklist.snapshot().users[0].reason.length, 100);
    blacklist.removeUser(U1);
});

test('actions du propriétaire : le bot revérifie lui-même que la demande vient du propriétaire', async () => {
    const left = []; const dms = [];
    const client = { guilds: { cache: new Collection([[G1, fakeGuild(G1, 'Serveur A', left, dms)]]) } };
    for (const field of ['owner_leave', 'owner_bl_add', 'owner_bl_remove', 'owner_gbl_remove']) {
        const refused = await applyAction(client, action(field, G1, U1)); // une personne qui n'est pas le propriétaire
        assert.deepEqual([refused.ok, refused.message], [false, 'Réservé au propriétaire du bot'], field);
    }
    assert.deepEqual(left, []);
    assert.equal(blacklist.isUserBlacklisted(G1), false);
    assert.equal((await applyAction(client, action('owner_bl_add', 'pas-un-id', OWNER))).ok, false);
    assert.equal((await applyAction(client, action('owner_inconnue', G1, OWNER))).ok, false);
});

test('quitter un serveur : le propriétaire du serveur est prévenu avec la raison, option blacklist, serveur inconnu refusé', async () => {
    const left = []; const dms = [];
    const client = { guilds: { cache: new Collection([[G1, fakeGuild(G1, 'Serveur A', left, dms)], [G2, fakeGuild(G2, 'Serveur B', left, dms)]]) } };

    const simple = await applyAction(client, action('owner_leave', G1, OWNER, { reason: 'test', blacklist: false }));
    assert.equal(simple.ok, true);
    assert.deepEqual(left, [G1]);
    assert.match(dms[0], /a retiré \*\*KernelBot\*\* du serveur \*\*Serveur A\*\*/);
    assert.match(dms[0], /Raison :\*\* test/);
    assert.equal(dms[0].includes('ne pourra pas être ajouté'), false);
    assert.equal(blacklist.isGuildBlacklisted(G1), false);

    const strict = await applyAction(client, action('owner_leave', G2, OWNER, { reason: 'spam', blacklist: true }));
    assert.equal(strict.ok, true);
    assert.deepEqual(left, [G1, G2]);
    assert.match(dms[1], /ne pourra pas être ajouté de nouveau/);
    assert.equal(blacklist.isGuildBlacklisted(G2), true);
    assert.equal(blacklist.snapshot().guilds[0].name, 'Serveur B');

    const missing = await applyAction({ guilds: { cache: new Collection() } }, action('owner_leave', '800000000000000009', OWNER));
    assert.deepEqual([missing.ok, missing.message], [false, 'Le bot n\'est plus sur ce serveur']);

    // un serveur blacklisté qui réinvite le bot : le bot repart aussitôt
    const again = fakeGuild(G2, 'Serveur B', left, []);
    assert.equal(await leaveIfBlacklisted(again), true);
    assert.equal(left.at(-1), G2);
    assert.equal(await leaveIfBlacklisted(fakeGuild('800000000000000007', 'Autre', left, [])), false);
    assert.equal(blacklist.removeGuild(G2), true);
});

test('blacklist de membres : plus aucune commande (message d\'explication une fois), propriétaire exempté, retrait possible', async () => {
    const client = { guilds: { cache: new Collection() } };
    assert.equal((await applyAction(client, action('owner_bl_add', U1, OWNER, { reason: 'abus' }))).ok, true);

    const first = await run('k!help', { authorId: U1 });
    assert.equal(first.handled, true);
    assert.match(first.sent[0].content, /plus accès aux commandes de ce bot/);
    assert.equal(first.sent[0].embeds, undefined); // le manuel ne s'est pas exécuté
    const second = await run('k!help', { authorId: U1 });
    assert.equal(second.sent.length, 0); // silence ensuite
    const dm = await run('k!ping', { authorId: U1, dm: true });
    assert.equal(dm.sent.length, 0);
    assert.equal((await run('k!avatar', { authorId: U1, dm: true })).sent.length, 0);

    advance(7 * 60 * 60 * 1000);
    assert.match((await run('k!help', { authorId: U1 })).sent[0].content, /plus accès/); // rappel après 6 h

    const ownerHelp = await run('k!help', { authorId: OWNER });
    assert.equal(ownerHelp.sent[0].embeds.length > 0, true);
    assert.equal((await run('salut', { authorId: U1 })).sent.length, 0); // un simple message n'obtient aucune réponse

    assert.equal((await applyAction(client, action('owner_bl_remove', U1, OWNER))).ok, true);
    assert.equal((await run('k!help', { authorId: U1 })).sent[0].embeds.length > 0, true);
    assert.equal((await applyAction(client, action('owner_bl_remove', U1, OWNER))).ok, false);
});

test('blacklist : les messages interserveur d\'un membre blacklisté ne sont plus relayés', async () => {
    globalData.interserveurs.abc = { channels: [{ channelId: 'c-src', webhookId: '1', webhookToken: 't' }, { channelId: 'c-dst', webhookId: '2', webhookToken: 't' }] };
    const original = WebhookClient.prototype.send;
    const sent = [];
    WebhookClient.prototype.send = async function send(payload) { sent.push(payload.content); return {}; };
    try {
        const message = (id) => ({ content: 'salut', channel: { id: 'c-src' }, guild: { name: 'S' }, author: { id, username: 'bob', displayAvatarURL: () => 'https://x/a.png' }, attachments: new Map() });
        await relayMessage(message(U1));
        assert.equal(sent.length, 1);
        blacklist.addUser(U1);
        await relayMessage(message(U1));
        assert.equal(sent.length, 1);
        blacklist.removeUser(U1);
    } finally {
        WebhookClient.prototype.send = original;
        delete globalData.interserveurs.abc;
    }
});

test('synchro : une action du propriétaire met à jour la liste envoyée au site (état du bot avec la blacklist)', async () => {
    const left = []; const dms = [];
    const guilds = new Collection([[G1, fakeGuild(G1, 'Serveur A', left, dms)]]);
    const calls = [];
    let reply = { ok: true, actions: [{ id: 5, guildId: G1, userId: OWNER, field: 'owner_leave', value: JSON.stringify({ reason: 'r', blacklist: true }) }], refresh: [] };
    const fetchImpl = async (url, options) => {
        const route = new URL(url).searchParams.get('r');
        calls.push({ route, body: JSON.parse(options.body) });
        if (route === 'sync') { const current = reply; reply = { ok: true, actions: [], refresh: [] }; return { ok: true, status: 200, text: async () => JSON.stringify(current) }; }
        return { ok: true, status: 200, text: async () => '{"ok":true}' };
    };
    const bridge = createBridge({ discordClient: { isReady: () => true, ws: { ping: 1 }, guilds: { cache: guilds }, users: { fetch: async () => null } }, settings: { url: 'https://site.test', secret: '0123456789abcdef0123456789abcdef' }, fetchImpl, log: { info() {}, warn() {} } });
    await bridge.sync();
    assert.deepEqual(left, [G1]);
    const push = calls.find((call) => call.route === 'push');
    assert.ok(push.body.bot, 'l\'état du bot est renvoyé tout de suite');
    assert.deepEqual(push.body.bot.blacklist.guilds.map((g) => g.id), [G1]);
    // Les réponses partent avant l'envoi de l'état : c'est le 2e appel « sync ».
    assert.deepEqual(calls.filter((call) => call.route === 'sync')[1].body.acks, [{ id: 5, ok: true, message: 'Le bot a quitté Serveur A (blacklisté)' }]);
    const status = bridge.botStatus();
    assert.deepEqual(Object.keys(status.servers[0]).sort(), ['id', 'isPro', 'joinedAt', 'members', 'name', 'ownerId']); // pas de contenu des serveurs
    blacklist.removeGuild(G1);
});

test('blacklist : boutons, menus et formulaires ne répondent plus (message d\'explication), même en message privé', async () => {
    const { dispatch } = require('../src/events/interactionCreate');
    const replies = [];
    const interaction = (userId, guild) => ({
        user: { id: userId }, guild, customId: 'btn_confession', isRepliable: () => true, isButton: () => true, isStringSelectMenu: () => false, isChatInputCommand: () => false,
        replied: false, deferred: false, reply: async (payload) => { replies.push(payload); },
    });
    blacklist.addUser(U1, { reason: 'abus' });
    await dispatch(interaction(U1, { id: 'g1' }));
    await dispatch(interaction(U1, null));
    assert.equal(replies.length, 2);
    assert.match(String(replies[0].content), /plus accès aux commandes de ce bot[\s\S]*Raison : abus[\s\S]*contester/);
    blacklist.removeUser(U1);
});

test('version Pro : seul le propriétaire du bot la change (action revérifiée par le bot), sur un serveur où le bot est présent', async () => {
    const { getGuildConfig } = require('../src/storage/guildConfig');
    const guilds = new Collection([[G1, { ...fakeGuild(G1, 'Serveur A', [], []), members: { fetch: async () => null } }]]);
    const client = { guilds: { cache: guilds } };
    const pro = (userId, on, guildId = G1) => applyAction(client, action('owner_pro', guildId, userId, { pro: on }));

    const refused = await pro(U1, true); // une personne qui n'est pas le propriétaire : même si le site la laisse passer
    assert.deepEqual([refused.ok, refused.message], [false, 'Réservé au propriétaire du bot']);
    assert.equal(getGuildConfig(G1).isPro, false);

    const on = await pro(OWNER, true);
    assert.deepEqual([on.ok, on.message], [true, 'Version Pro activée sur Serveur A']);
    assert.equal(getGuildConfig(G1).isPro, true);

    const off = await pro(OWNER, false);
    assert.equal(off.message, 'Version Pro retirée sur Serveur A');
    assert.equal(getGuildConfig(G1).isPro, false);

    assert.deepEqual([(await pro(OWNER, true, '800000000000000009')).ok, getGuildConfig('800000000000000009').isPro], [false, false]); // serveur inconnu : rien créé en Pro
    assert.equal((await applyAction(client, { id: 1, field: 'owner_pro', guildId: G1, userId: OWNER, value: 'pas du json' })).ok, true); // valeur illisible : traité comme "retirer", jamais "activer"
    assert.equal(getGuildConfig(G1).isPro, false);

    // l'administrateur d'un serveur ne peut pas se donner le Pro par les autres chemins
    const viaSetting = await applyAction(client, { id: 2, field: 'isPro', guildId: G1, userId: G1, value: '1' });
    assert.equal(viaSetting.ok, false);
    assert.equal(getGuildConfig(G1).isPro, false);
});
