'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection } = require('discord.js');
const { fakeMessage } = require('./helpers');

let clock = Date.now();
Date.now = () => clock;
const advance = (ms) => { clock += ms; };

const { handlePrefixCommand } = require('../src/prefix/dispatcher');
const { getGuildConfig } = require('../src/storage/guildConfig');
const { awardChatLevels, xpForLevel } = require('../src/services/levels');
const { applyAction } = require('../src/services/bridge/actions');
const { buildGuildSnapshot } = require('../src/services/bridge/snapshot');
const { importSettings } = require('../src/services/configImport');

const run = async (content, options = {}) => {
    advance(60_000);
    const fake = fakeMessage(content, options);
    await handlePrefixCommand(fake.message, fake.member);
    return fake;
};
const text = (fake) => [...fake.sent, ...fake.dms].map((payload) => payload.content || payload.embeds?.map((embed) => embed.toJSON().description || embed.toJSON().title).join(' ')).join('\n');

function chat(config, userId = 'u1') {
    const log = { messages: [], rolesAdded: [] };
    const reward = { id: 'role-lvl1', name: 'Bavard' };
    config.levelRoles = { 1: reward.id };
    config.levelXp[userId] = xpForLevel(1) - 1; // le prochain message fait passer au niveau 1
    delete config.lastLevelMessageXp[userId];
    const member = { id: userId, guild: { roles: { cache: new Map([[reward.id, reward]]) } }, roles: { cache: new Set(), add: async (role) => { log.rolesAdded.push(role.id); } } };
    const message = { author: { toString: () => `<@${userId}>` }, channel: { send: async (content) => { log.messages.push(content); } } };
    return { log, member, message };
}

test('niveaux activés + messages activés : XP, rôle de récompense et annonce', async () => {
    const config = getGuildConfig('gl1');
    assert.deepEqual([config.levelsEnabled, config.levelMessages], [true, true]); // par défaut : comme avant
    const { log, member, message } = chat(config);
    assert.equal(await awardChatLevels(message, member, config), true);
    assert.equal(config.levelXp.u1 >= xpForLevel(1), true);
    assert.deepEqual(log.rolesAdded, ['role-lvl1']);
    assert.equal(log.messages.length, 1);
    assert.match(log.messages[0], /passe \*\*niveau 1\*\* et débloque le rôle \*\*Bavard\*\*/);
});

test('messages de niveau désactivés : les niveaux continuent en silence (XP et rôle), aucune annonce', async () => {
    const config = getGuildConfig('gl2');
    config.levelMessages = false;
    const { log, member, message } = chat(config);
    assert.equal(await awardChatLevels(message, member, config), true);
    assert.equal(config.levelXp.u1 >= xpForLevel(1), true);
    assert.deepEqual(log.rolesAdded, ['role-lvl1']);
    assert.deepEqual(log.messages, []);
});

test('niveaux désactivés : ni XP, ni rôle, ni annonce ; les XP déjà gagnés sont gardés ; réactivation = ça repart', async () => {
    const config = getGuildConfig('gl3');
    config.levelsEnabled = false;
    const { log, member, message } = chat(config);
    const before = config.levelXp.u1;
    assert.equal(await awardChatLevels(message, member, config), false);
    assert.equal(config.levelXp.u1, before);
    assert.deepEqual(log.rolesAdded, []);
    assert.deepEqual(log.messages, []);
    assert.equal(config.lastLevelMessageXp.u1, undefined);

    config.levelsEnabled = true;
    assert.equal(await awardChatLevels(message, member, config), true);
    assert.equal(log.messages.length, 1);
});

test('k!levels : administrateur seulement, désactive/active, messages oui/non, état, journal d\'audit', async () => {
    const admin = { permissions: ['Administrator'] };
    assert.match(text(await run('k!levels desactiver')), /Admin requis|Permission/);
    assert.equal(getGuildConfig('g1').levelsEnabled, true);

    assert.match(text(await run('k!levels desactiver', admin)), /Niveaux \*\*désactivés\*\*.*XP déjà gagnés sont gardés/s);
    assert.equal(getGuildConfig('g1').levelsEnabled, false);
    assert.match(text(await run('k!levels messages non', admin)), /Messages de niveau \*\*désactivés\*\*.*en silence/s);
    assert.equal(getGuildConfig('g1').levelMessages, false);

    const view = text(await run('k!levels voir', admin));
    assert.match(view, /Niveaux :\*\* désactivés/);
    assert.match(view, /Messages de niveau :\*\* désactivés/);
    assert.match(view, /avantage \*\*Pro\*\*/); // serveur non Pro : dit que c'est inactif

    assert.match(text(await run('k!levels activer', admin)), /Niveaux \*\*activés\*\*/);
    assert.match(text(await run('k!levels messages oui', admin)), /Messages de niveau \*\*activés\*\*/);
    assert.deepEqual([getGuildConfig('g1').levelsEnabled, getGuildConfig('g1').levelMessages], [true, true]);

    const audit = getGuildConfig('g1').auditLog.map((entry) => entry.text).reverse();
    assert.deepEqual(audit.slice(0, 4), ['Niveaux désactivés', 'Messages de niveau désactivés', 'Niveaux activés', 'Messages de niveau activés']);
});

test('k!rank : dit que les niveaux sont désactivés (serveur Pro)', async () => {
    const config = getGuildConfig('g1');
    config.isPro = true;
    config.levelsEnabled = false;
    assert.match(text(await run('k!rank')), /Les niveaux sont désactivés sur ce serveur/);
    config.levelsEnabled = true;
    assert.match((await run('k!rank')).sent[0].embeds[0].toJSON().title, /Niveau de/);
    config.isPro = false;
});

test('tableau de bord : les deux réglages sont visibles, modifiables par le gérant, vérifiés par le bot, journalisés', async () => {
    const GUILD = '444444444444444444';
    const OWNER = '100000000000000001';
    const guild = { id: GUILD, name: 'Serveur', ownerId: OWNER, memberCount: 3, iconURL: () => null, channels: { cache: new Collection() }, members: { cache: new Collection(), fetch: async () => null } };
    const client = { guilds: { cache: new Collection([[GUILD, guild]]) } };
    const settings = buildGuildSnapshot(guild).data.settings;
    assert.deepEqual([settings.levelsEnabled, settings.levelMessages], [true, true]);

    assert.deepEqual(await applyAction(client, { id: 1, field: 'levelsEnabled', guildId: GUILD, userId: OWNER, value: '0' }), { ok: true, message: 'Appliqué' });
    assert.equal(getGuildConfig(GUILD).levelsEnabled, false);
    assert.equal((await applyAction(client, { id: 2, field: 'levelMessages', guildId: GUILD, userId: OWNER, value: false })).ok, true);
    assert.equal(getGuildConfig(GUILD).levelMessages, false);
    assert.equal((await applyAction(client, { id: 3, field: 'levelsEnabled', guildId: GUILD, userId: OWNER, value: 'oui' })).ok, false);
    assert.equal(getGuildConfig(GUILD).levelsEnabled, false);
    assert.equal((await applyAction(client, { id: 4, field: 'levelsEnabled', guildId: GUILD, userId: '100000000000000009', value: '1' })).ok, false); // pas gérant
    assert.deepEqual(getGuildConfig(GUILD).auditLog.map((entry) => entry.text).reverse(), ['Tableau de bord : Niveaux -> désactivé', 'Tableau de bord : Messages de niveau -> désactivé']);
    assert.equal(buildGuildSnapshot(guild).data.settings.levelsEnabled, false);
});

test('export/import de configuration : les deux réglages sont repris, une valeur fausse est refusée', () => {
    const guild = { id: 'g1', channels: { cache: new Collection() }, roles: { cache: new Collection() } };
    const config = getGuildConfig('gimpl');
    const result = importSettings({ levelsEnabled: false, levelMessages: 'peut-être' }, guild, config);
    assert.equal(config.levelsEnabled, false);
    assert.equal(config.levelMessages, true);
    assert.deepEqual(result.applied, ['levelsEnabled']);
    assert.equal(result.refused[0].key, 'levelMessages');
});
