'use strict';

// 1.26.0 : suivi des invitations, statistiques par jour, annonces depuis le site.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Collection, PermissionFlagsBits: P, PermissionsBitField } = require('discord.js');
const { fakeMessage } = require('./helpers');
const client = require('../src/client');
const { handlePrefixCommand } = require('../src/prefix/dispatcher');
const { getGuildConfig } = require('../src/storage/guildConfig');
const invites = require('../src/services/invites');
const { countDaily, dailySeries, pruneDaily, dayOf } = require('../src/services/dailyStats');
const { applyAction } = require('../src/services/bridge/actions');
const { applySetting } = require('../src/services/settingsSchema');
const privacy = require('../src/services/privacy');

const ID = (n) => String(200000000000000000n + BigInt(n));
const ALL = new PermissionsBitField(PermissionsBitField.All);
const DAY = 86_400_000;

function fakeGuild(id, me = ALL) {
    const guild = {
        id, name: 'S', ownerId: ID(1), features: [], list: [],
        roles: { cache: new Collection() }, channels: { cache: new Collection() },
        members: { me: { id: 'bot', permissions: me }, cache: new Collection(), fetch: async (userId) => guild.members.cache.get(userId) },
        invites: { fetch: async () => new Collection(guild.list.map((invite) => [invite.code, { ...invite }])) },
    };
    return guild;
}
function textChannel(guild, id, permissionsFor = () => ALL) {
    const sent = [];
    guild.channels.cache.set(id, { id, sent, isTextBased: () => true, permissionsFor, send: async (payload) => { sent.push(payload); return {}; } });
    return sent;
}
function arrive(guild, id) {
    const member = { id, guild, user: { bot: false } };
    guild.members.cache.set(id, member);
    return invites.trackJoin(member);
}

test('invitations : la bonne invitation est trouvée, le doute donne « inconnue »', () => {
    const map = (entries) => new Map(entries.map(([code, uses, maxUses = 0, extra = {}]) => [code, { uses, maxUses, inviterId: ID(1), expiresAt: null, ...extra }]));
    assert.equal(invites.findUsed(map([['a', 1], ['b', 4]]), map([['a', 1], ['b', 5]])), 'b');
    assert.equal(invites.findUsed(map([['a', 1], ['b', 4]]), map([['a', 2], ['b', 5]])), null, 'deux possibles');
    assert.equal(invites.findUsed(map([['a', 1]]), map([['a', 1]])), null, 'aucune');
    assert.equal(invites.findUsed(map([['a', 0, 1]]), map([])), 'a', 'invitation à usage unique épuisée');
    assert.equal(invites.findUsed(map([['a', 0, 5]]), map([])), null, 'invitation supprimée avant sa fin');
    assert.equal(invites.findUsed(map([['a', 0, 1, { expiresAt: 5 }]]), map([]), 10), null, 'invitation expirée');
    assert.equal(invites.findUsed(map([['a', 0, 1, { deletedAt: 0 + 1 }]]), map([]), 60_000), null, 'supprimée il y a longtemps');
});

test('invitations : arrivée comptée et annoncée, départ retiré, arrivées simultanées', async () => {
    const guild = fakeGuild(ID(100));
    const config = getGuildConfig(guild.id);
    const sent = textChannel(guild, ID(50));
    guild.list = [{ code: 'tom', uses: 3, inviterId: ID(2) }, { code: 'lea', uses: 0, inviterId: ID(3) }];
    assert.equal(applySetting(guild, 'invites.enabled', true).ok, true);
    assert.equal(applySetting(guild, 'invites.channelId', ID(50)).ok, true);
    await new Promise((resolve) => setImmediate(resolve));

    guild.list[0].uses = 4;
    await arrive(guild, ID(10));
    assert.equal(config.invites.joins[ID(10)], ID(2));
    assert.match(sent[0].content, new RegExp(`invité par <@${ID(2)}> \\(1 `));
    assert.deepEqual(sent[0].allowedMentions, { parse: [] });

    guild.list[0].uses = 6;
    await Promise.all([arrive(guild, ID(11)), arrive(guild, ID(12))]);
    assert.deepEqual(invites.rankInviters(config), [{ userId: ID(2), count: 3 }]);

    await arrive(guild, ID(13));
    assert.match(sent.at(-1).content, /invitation inconnue/);
    assert.equal(ID(13) in config.invites.joins, false);

    invites.trackLeave(config, ID(10));
    assert.equal(invites.countInvited(config, ID(2)), 2);

    guild.members.cache.delete(ID(11));
    guild.members.fetch = async () => guild.members.cache;
    await invites.startInvites(guild);
    assert.deepEqual(config.invites.joins, { [ID(12)]: ID(2) }, 'parti pendant une coupure du bot');

    guild.invites.fetch = async () => { throw new Error('Missing Permissions'); };
    await arrive(guild, ID(14));
    assert.match(sent.at(-1).content, /invitation inconnue/);
});

test('invitations : permission exigée, refus du suivi respecté, export et suppression', async () => {
    const weak = fakeGuild(ID(101), new PermissionsBitField(P.ViewChannel));
    assert.match(applySetting(weak, 'invites.enabled', true).message, /Gérer le serveur/);
    assert.equal(applySetting(weak, 'invites.enabled', false).ok, true);

    const guild = fakeGuild(ID(102));
    const config = getGuildConfig(guild.id);
    guild.list = [{ code: 'x', uses: 0, inviterId: ID(2) }];
    applySetting(guild, 'invites.enabled', true);
    await new Promise((resolve) => setImmediate(resolve));
    privacy.setOptOut(ID(20), true);
    guild.list[0].uses = 1;
    await arrive(guild, ID(20));
    privacy.setOptOut(ID(20), false);
    assert.deepEqual(config.invites.joins, {});

    config.invites.joins = { [ID(21)]: ID(2), [ID(22)]: ID(3) };
    client.guilds.cache.set(guild.id, guild);
    const mine = privacy.exportUserData(ID(21));
    assert.equal(JSON.stringify(mine).includes(ID(2)), false, 'l\'identité de la personne qui a invité n\'est pas exportée');
    assert.equal(mine.serveurs.find((entry) => entry.id === guild.id).invitations.arriveeParInvitationConnue, true);
    privacy.eraseUserData(ID(2));
    assert.deepEqual(config.invites.joins, { [ID(22)]: ID(3) });
    client.guilds.cache.delete(guild.id);
});

test('k!invitations : classement ouvert à tous, activation réservée aux administrateurs', async () => {
    const config = getGuildConfig('g1');
    const run = async (content, permissions = []) => {
        const { message, member, sent } = fakeMessage(content, { permissions });
        message.guild.members.me = { permissions: ALL };
        message.guild.invites = { fetch: async () => new Collection() };
        await handlePrefixCommand(message, member);
        return sent.at(-1);
    };
    assert.match((await run('k!invitations classement')).content, /désactivé/);
    await run('k!invitations activer');
    assert.equal(config.invites.enabled, false);
    await run('k!invitations activer', ['Administrator']);
    assert.equal(config.invites.enabled, true);
    config.invites.joins = { a: ID(5), b: ID(5), c: ID(6) };
    const embed = (await run('k!invitations classement')).embeds[0].toJSON();
    assert.match(embed.description, new RegExp(`^\\*\\*1\\.\\*\\* <@${ID(5)}> : \\*\\*2\\*\\*`));
    await run('k!invitations desactiver', ['Administrator']);
    assert.equal(config.invites.enabled, false);
});

test('statistiques : totaux du jour, jours vides à zéro, rien avant le premier jour, 90 jours gardés', () => {
    const now = Date.now();
    const config = { dailyStats: {} };
    assert.deepEqual(dailySeries(config), []);
    countDaily(config, 'joins');
    countDaily(config, 'joins');
    countDaily(config, 'messages');
    assert.deepEqual(config.dailyStats[dayOf()], { joins: 2, leaves: 0, messages: 1 });

    config.dailyStats[dayOf(now - 3 * DAY)] = { joins: 0, leaves: 4, messages: 9 };
    const series = dailySeries(config, 30, now);
    assert.equal(series.length, 4);
    assert.deepEqual([series[0].leaves, series[1].messages, series[3].joins], [4, 0, 2]);

    config.dailyStats[dayOf(now - 100 * DAY)] = { joins: 1, leaves: 1, messages: 1 };
    assert.equal(dailySeries(config, 30, now).length, 30);
    assert.equal(pruneDaily(config, now), true);
    assert.equal(Object.keys(config.dailyStats).length, 2);
});

test('annonces : publiée une fois sans mention, refusée sans droit, trop vieille ou invalide', async () => {
    const guild = fakeGuild(ID(103));
    const manager = { id: ID(30), permissions: ALL };
    guild.members.cache.set(manager.id, manager);
    const readOnly = new PermissionsBitField(P.ViewChannel);
    const open = textChannel(guild, ID(60));
    const closed = textChannel(guild, ID(61), (who) => (who.id === manager.id ? readOnly : ALL));
    const mute = textChannel(guild, ID(62), (who) => (who.id === 'bot' ? readOnly : ALL));
    const fake = { guilds: { cache: new Collection([[guild.id, guild]]) } };
    const send = (value, extra = {}) => applyAction(fake, {
        guildId: guild.id, userId: manager.id, field: 'announce', createdAt: Math.floor(Date.now() / 1000),
        value: { channelId: ID(60), title: 'Soirée', text: 'Ce soir @everyone', color: '#5865f2', ...value }, ...extra,
    });

    assert.equal((await send({})).ok, true);
    assert.equal(open[0].embeds[0].toJSON().title, 'Soirée');
    assert.deepEqual(open[0].allowedMentions, { parse: [] });
    assert.equal((await send({ title: '' })).ok, true);

    assert.match((await send({ channelId: ID(61) })).message, /pas le droit/);
    assert.equal((await send({ channelId: ID(61) }, { userId: guild.ownerId })).ok, true, 'le propriétaire du serveur a tous les droits');
    assert.match((await send({ channelId: ID(62) })).message, /Kernel doit/);
    assert.match((await send({}, { createdAt: Math.floor(Date.now() / 1000) - 300 })).message, /trop ancienne/);
    for (const bad of [{ text: ' ' }, { text: 'x'.repeat(3001) }, { title: 'x'.repeat(201) }, { color: 'rouge' }, { channelId: ID(99) }]) assert.equal((await send(bad)).ok, false);
    assert.equal((await applyAction(fake, { guildId: guild.id, userId: ID(31), field: 'announce', value: null })).ok, false, 'pas gérant');
    assert.deepEqual([open.length, closed.length, mute.length], [2, 1, 0]);
});
