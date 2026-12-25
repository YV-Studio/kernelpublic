'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ChannelType, Collection, OverwriteType } = require('discord.js');
const { fakeMessage, USER_ID, ROLE_ID, GUILD_OWNER_ID } = require('./helpers');

// Le propriétaire du bot est USER_ID : il doit être traité comme n'importe quel membre sur un serveur.
process.env.BOT_OWNER_ID = USER_ID;
const { handlePrefixCommand } = require('../src/prefix/dispatcher');
const { PrefixInteraction } = require('../src/prefix/context');
const { PrefixOptions } = require('../src/prefix/options');
const { getGuildConfig } = require('../src/storage/guildConfig');
const { checkCommandRate } = require('../src/services/overload');
const { triggerLock, releaseLock } = require('../src/services/antiRaid');
const { depopChannel } = require('../src/services/depop');
const { deleteBackup } = require('../src/storage/depopBackups');
const { askConfirmation, handle: handleConfirm } = require('../src/interactions/confirm');

const STAFF = { id: ROLE_ID, name: 'Staff', managed: false };

// Chaque commande vient d'un membre différent, sauf indication contraire : la limite de débit (6 commandes
// en 5 secondes par membre) ne doit pas fausser les tests.
let counter = 0;
const run = async (content, options = {}) => {
    const fake = fakeMessage(content, { authorId: `8${String(++counter).padStart(17, '0')}`, ...options });
    const handled = await handlePrefixCommand(fake.message, fake.member);
    return { handled, ...fake };
};
const denied = (result) => /permission|Permission|Admin requis|réservé|Seul le propriétaire/.test(result.sent[0]?.content || '');

test('le propriétaire du bot n\'a aucun passe-droit sur un serveur', async () => {
    assert.equal(denied(await run('k!addword mot1', { authorId: USER_ID })), true);
    assert.equal(denied(await run('k!depopall', { authorId: USER_ID })), true);
    assert.deepEqual(getGuildConfig('g1').bannedWords, []);
    const setpro = await run('k!setpro oui', { authorId: USER_ID });
    assert.equal(setpro.sent[0].embeds[0].toJSON().title, 'Version Pro activée');
    assert.equal(denied(await run('k!setpro oui', { authorId: '123456789012345678' })), true);
});

test('k!permall : réservé au propriétaire du serveur, puis le rôle accède à toutes les commandes', async () => {
    const options = { roles: [STAFF] };

    // Ni le propriétaire du bot, ni un administrateur, ni un simple membre ne peuvent autoriser un rôle.
    for (const attempt of [{ authorId: USER_ID }, { permissions: ['Administrator'] }, {}]) {
        const result = await run(`k!permall ${ROLE_ID}`, { ...options, ...attempt });
        assert.equal(denied(result), true);
    }
    assert.deepEqual(getGuildConfig('g1').commandRoleIds, []);

    // Sans le rôle, !addword reste refusé.
    assert.equal(denied(await run('k!addword interdit1', { roleIds: [ROLE_ID] })), true);

    // Le propriétaire du serveur autorise le rôle.
    const added = await run(`k!permall ${ROLE_ID}`, { ...options, authorId: GUILD_OWNER_ID });
    assert.match(added.sent[0].content, /toutes\*\* les commandes/);
    assert.deepEqual(getGuildConfig('g1').commandRoleIds, [ROLE_ID]);
    assert.match((await run(`k!permall ${ROLE_ID}`, { ...options, authorId: GUILD_OWNER_ID })).sent[0].content, /déjà autorisé/);
    assert.match((await run('k!permall', { ...options, authorId: GUILD_OWNER_ID })).sent[0].content, /\*\*Staff\*\*/);

    // Un membre avec ce rôle peut utiliser les commandes, mais pas gérer !permall lui-même.
    const allowed = await run('k!addword interdit1', { roleIds: [ROLE_ID] });
    assert.equal(denied(allowed), false);
    assert.ok(getGuildConfig('g1').bannedWords.includes('interdit1'));
    assert.equal(denied(await run(`k!permall ${ROLE_ID}`, { ...options, roleIds: [ROLE_ID] })), true);
    assert.equal(denied(await run('k!setpro oui', { roleIds: [ROLE_ID], authorId: '123456789012345678' })), true);
    // Un membre sans le rôle reste refusé.
    assert.equal(denied(await run('k!addword interdit2')), true);

    // Retrait.
    const removed = await run(`k!unpermall ${ROLE_ID}`, { ...options, authorId: GUILD_OWNER_ID });
    assert.match(removed.sent[0].content, /n'a plus accès/);
    assert.deepEqual(getGuildConfig('g1').commandRoleIds, []);
    assert.equal(denied(await run('k!addword interdit2', { roleIds: [ROLE_ID] })), true);
});

test('limite de débit : seul le membre qui abuse est bloqué, avec un seul avertissement', () => {
    for (let i = 0; i < 6; i++) assert.equal(checkCommandRate('spammeur'), null);
    const first = checkCommandRate('spammeur');
    assert.equal(first.notify, true);
    assert.ok(first.remaining >= 1 && first.remaining <= 30);
    assert.equal(checkCommandRate('spammeur').notify, false);
    assert.equal(checkCommandRate('autre-membre'), null);
});

function fakeRaidGuild(count) {
    const edits = [];
    const channels = new Collection();
    for (let i = 0; i < count; i++) {
        const id = `55000000000000000${i}`;
        channels.set(id, {
            id,
            type: ChannelType.GuildText,
            permissionOverwrites: { cache: new Collection(), edit: async (target, permissions) => { await new Promise((resolve) => setTimeout(resolve, 5)); edits.push({ id, permissions }); } },
        });
    }
    return { guild: { id: 'raid-guild', roles: { everyone: { id: 'everyone' } }, channels: { cache: channels } }, edits };
}

test('anti-raid : plusieurs déclenchements simultanés ne verrouillent qu\'une fois et gardent tous les états', async () => {
    const { guild, edits } = fakeRaidGuild(4);
    const config = getGuildConfig(guild.id);
    const results = await Promise.all([triggerLock(guild, config), triggerLock(guild, config), triggerLock(guild, config)]);
    assert.deepEqual(results, [true, false, false]);
    assert.equal(edits.length, 4);
    assert.equal(Object.keys(config.raidLock.channels).length, 4);

    await releaseLock(guild);
    assert.equal(config.raidLock, null);
    assert.equal(edits.length, 8);
    assert.ok(edits.slice(4).every((edit) => edit.permissions.SendMessages === null));
});

test('k!unlock : ne touche pas à un salon que le bot n\'a pas verrouillé, restaure celui qu\'il a verrouillé', async () => {
    const edits = [];
    const channel = { id: '333333333333333333', name: 'annonces', permissionOverwrites: { cache: new Map(), edit: async (target, permissions) => { edits.push(permissions); } } };
    const options = { permissions: ['ManageChannels'], channel };

    const refused = await run('k!unlock', options);
    assert.match(refused.sent[0].content, /pas été verrouillé par le bot/);
    assert.equal(edits.length, 0);

    await run('k!lock', options);
    assert.deepEqual(edits, [{ SendMessages: false }]);
    await run('k!unlock', options);
    assert.deepEqual(edits, [{ SendMessages: false }, { SendMessages: null }]);
    assert.deepEqual(getGuildConfig('g1').lockedChannels, {});
});

test('confirmation : seul l\'auteur confirme, une seule fois ; annuler n\'exécute rien', async () => {
    const make = () => {
        const fake = fakeMessage('k!x');
        const interaction = new PrefixInteraction({ message: fake.message, member: fake.member, commandName: 'x', subcommand: null, options: new PrefixOptions(null, new Map()) });
        return { fake, interaction };
    };
    const click = (customId, userId) => {
        const calls = [];
        return { calls, interaction: { isButton: () => true, customId, user: { id: userId }, update: async (payload) => calls.push(['update', payload]), reply: async (payload) => calls.push(['reply', payload]) } };
    };
    const idsOf = (fake) => fake.sent[0].components[0].toJSON().components.map((button) => button.custom_id);

    let ran = 0;
    const first = make();
    await askConfirmation(first.interaction, { title: 'Titre', description: 'Texte', run: async () => { ran++; } });
    const [ok, no] = idsOf(first.fake);

    const stranger = click(ok, 'inconnu');
    assert.equal(await handleConfirm(stranger.interaction), true);
    assert.equal(stranger.calls[0][0], 'reply');
    assert.equal(ran, 0);

    const owner = click(ok, USER_ID);
    await handleConfirm(owner.interaction);
    assert.equal(ran, 1);
    assert.equal(owner.calls[0][0], 'update');
    await handleConfirm(click(ok, USER_ID).interaction);
    assert.equal(ran, 1);
    assert.equal(await handleConfirm(click(no, USER_ID).interaction), true);

    const second = make();
    await askConfirmation(second.interaction, { title: 'Titre', description: 'Texte', run: async () => { ran++; } });
    const cancel = click(idsOf(second.fake)[1], USER_ID);
    await handleConfirm(cancel.interaction);
    assert.equal(ran, 1);
    assert.match(cancel.calls[0][1].content, /Annulé/);
});

test('k!depopall et !lockall demandent une confirmation avant toute modification', async () => {
    for (const command of ['k!depopall', 'k!lockall']) {
        const edits = [];
        const channels = new Collection([['600000000000000001', {
            id: '600000000000000001', type: ChannelType.GuildText, name: 'general',
            permissionOverwrites: { cache: new Collection(), edit: async () => { edits.push(1); }, set: async () => { edits.push(1); } },
        }]]);
        const fake = fakeMessage(command, { permissions: ['Administrator'] });
        fake.message.guild.channels.cache = channels;
        await handlePrefixCommand(fake.message, fake.member);
        assert.equal(fake.sent.length, 1, command);
        assert.equal(fake.sent[0].components.length, 1, command);
        assert.equal(edits.length, 0, command);
    }
});

test('depop : le rôle du bot garde la vue du salon, tous les autres la perdent', async () => {
    const roles = new Collection([['G', { id: 'G' }], ['S', { id: 'S' }], ['B', { id: 'B' }]]);
    let applied = null;
    const channel = {
        id: '444000000000000001', name: 'test',
        guild: { id: 'G', roles: { cache: roles }, members: { me: { roles: { cache: new Set(['G', 'B']) } } } },
        permissionOverwrites: { cache: new Collection(), set: async (list) => { applied = list; } },
    };
    try {
        assert.equal(await depopChannel(channel), 'ok');
        const byId = Object.fromEntries(applied.map((entry) => [entry.id, entry]));
        assert.deepEqual(byId.B.allow, ['ViewChannel']);
        assert.deepEqual(byId.B.deny, []);
        assert.deepEqual(byId.G.deny, ['ViewChannel']);
        assert.deepEqual(byId.S.deny, ['ViewChannel']);
        assert.ok(applied.every((entry) => entry.type === OverwriteType.Role));
    } finally {
        deleteBackup(channel.id);
    }
});
