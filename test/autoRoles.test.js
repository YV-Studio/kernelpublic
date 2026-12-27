'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Collection } = require('discord.js');
require('./helpers');
const { getGuildConfig } = require('../src/storage/guildConfig');
const { syncAutoRoles } = require('../src/services/autoRoles');

function fakeGuild(id) {
    const guild = { id, name: 'S', available: true, memberCount: 0, calls: [], roles: { cache: new Collection() }, members: { cache: new Collection() } };
    for (const [roleId, editable] of [['r1', true], ['r2', true], ['haut', false]]) guild.roles.cache.set(roleId, { id: roleId, editable });
    guild.make = (userId, { roles = [], bot = false, fail = false } = {}) => {
        const cache = new Collection(roles.map((r) => [r, {}]));
        return { id: userId, guild, user: { bot }, roles: { cache, add: async (role) => { guild.calls.push(`${userId}:${role.id}`); if (fail) throw new Error('Discord'); cache.set(role.id, role); } } };
    };
    return guild;
}

test('auto-rôles : tous les membres sont rattrapés, y compris ceux arrivés bot éteint', async () => {
    const guild = fakeGuild('ar1');
    getGuildConfig('ar1').autoRoleIds = ['r1', 'haut', 'supprime', 'r2'];
    const everyone = [guild.make('ancien', { roles: ['r1', 'r2'] }), guild.make('erreur', { fail: true }), guild.make('manque'), guild.make('partiel', { roles: ['r1'] }), guild.make('robot', { bot: true })];
    guild.memberCount = everyone.length;
    guild.members.cache.set('ancien', everyone[0]);
    let fetched = 0;
    guild.members.fetch = async () => { fetched += 1; for (const m of everyone) guild.members.cache.set(m.id, m); };

    await Promise.all([syncAutoRoles(guild), syncAutoRoles(guild)]);
    assert.equal(fetched, 1, 'un seul rattrapage à la fois');
    assert.deepEqual(guild.calls, ['erreur:r1', 'erreur:r2', 'manque:r1', 'manque:r2', 'partiel:r2']);

    guild.calls.length = 0;
    everyone[2].roles.cache.delete('r1');
    await syncAutoRoles(guild);
    assert.deepEqual(guild.calls, ['erreur:r1', 'erreur:r2', 'manque:r1'], 'échec réessayé, rôle retiré redonné, rien d\'inutile');
    assert.equal(fetched, 1);
});

test('auto-rôles : liste des membres refusée par Discord, les membres connus sont quand même servis', async () => {
    const guild = fakeGuild('ar2');
    guild.memberCount = 5;
    guild.members.cache.set('a', guild.make('a'));
    guild.members.fetch = async () => { throw new Error('limite'); };
    await syncAutoRoles(guild);
    assert.deepEqual(guild.calls, [], 'aucun auto-rôle réglé');
    getGuildConfig('ar2').autoRoleIds = ['r1'];
    await syncAutoRoles(guild);
    assert.deepEqual(guild.calls, ['a:r1']);
});
