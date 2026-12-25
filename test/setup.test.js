'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ChannelType, Collection } = require('discord.js');
const { fakeMessage } = require('./helpers');
const { handlePrefixCommand } = require('../src/prefix/dispatcher');
const { lookupCommand } = require('../src/prefix/lookup');
const { getGuildConfig } = require('../src/storage/guildConfig');
const client = require('../src/client');
const {
    buildPanelMessage, quickStartEmbeds, accessEmbed, findSendableChannels, postSetupPanel,
} = require('../src/services/setupPanel');
const { handle } = require('../src/interactions/setupPanel');
const { onGuildCreate } = require('../src/events/guildCreate');

const OWNER = '777777777777777777';
const EPHEMERAL = 64;

function fakeChannel(id, { position = 0, parent = null, canSend = true, type = ChannelType.GuildText, send } = {}) {
    return {
        id, type, rawPosition: position, parent, name: id, toString: () => `<#${id}>`,
        isTextBased: () => type === ChannelType.GuildText,
        permissionsFor: () => ({ has: () => canSend }),
        send: send || (async () => ({ id: `msg-${id}` })),
    };
}

function fakeGuild({ id, permissions = [], roles = [], channels = [], myPosition = 10 } = {}) {
    const has = (flag) => (Array.isArray(flag) ? flag.every((one) => permissions.includes(one)) : permissions.includes(flag));
    const guild = {
        id, name: id, ownerId: OWNER,
        roles: { cache: new Collection(roles.map((role) => [role.id, role])) },
        channels: { cache: new Collection(channels.map((channel) => [channel.id, channel])) },
        members: { me: { permissions: { has }, roles: { highest: { position: myPosition } } } },
        fetchOwner: async () => guild.owner,
        owner: { send: async () => {} },
    };
    return guild;
}

const role = (id, name, position = 1, managed = false) => ({ id, name, position, managed });

test('premier salon : ordre d\'affichage Discord, salons textuels où le bot peut écrire', () => {
    const category = { rawPosition: 0 };
    const guild = fakeGuild({
        id: 'order',
        channels: [
            fakeChannel('dans-categorie', { position: 0, parent: category }),
            fakeChannel('racine-3', { position: 3 }),
            fakeChannel('racine-1', { position: 1 }),
            fakeChannel('vocal', { position: 0, type: ChannelType.GuildVoice }),
            fakeChannel('interdit', { position: 0, canSend: false }),
        ],
    });
    assert.deepEqual(findSendableChannels(guild).map((channel) => channel.id), ['racine-1', 'racine-3', 'dans-categorie']);
});

test('panneau : état en direct des réglages obligatoires, menus et boutons', () => {
    const logs = fakeChannel('logs');
    const guild = fakeGuild({
        id: 'state', permissions: [], myPosition: 1,
        roles: [role('r-staff', 'Staff', 5), role('r-bot', 'Bot', 1, true)],
        channels: [logs],
    });
    const before = buildPanelMessage(guild);
    const text = before.embeds[0].toJSON().description;
    assert.match(text, /`\[À faire\]` \*\*Permissions du bot\*\* : il me manque : Voir les salons/);
    assert.match(text, /`\[À vérifier\]` \*\*Position de mon rôle\*\* : 1 rôle\(s\)/);
    assert.match(text, /`\[À faire\]` \*\*Rôles qui ont accès au bot\*\*/);
    assert.match(text, /`\[À faire\]` \*\*Salon de logs de modération\*\*/);
    assert.ok(text.length < 4096);

    // Menus : guide (12 pages), rôles d'accès, salon de logs, puis boutons.
    const rows = before.components.map((row) => row.toJSON().components);
    assert.deepEqual(rows.map((row) => row.map((component) => component.custom_id)), [['setup_page'], ['setup_roles'], ['setup_log'], ['setup_refresh', 'rules_edit']]);
    assert.equal(rows[0][0].options.length, 12);
    assert.ok(rows[0][0].options.some((option) => option.value === 'help:moderation'));
    assert.equal(rows[1][0].min_values, 0);
    assert.equal(rows[1][0].max_values, 10);

    // Tout réglé : tout passe à OK, et les rôles / le salon choisis sont préselectionnés.
    const config = getGuildConfig('state');
    config.commandRoleIds = ['r-staff'];
    config.logChannelId = 'logs';
    guild.members.me.permissions.has = () => true;
    guild.members.me.roles.highest.position = 99;
    const after = buildPanelMessage(guild);
    const done = after.embeds[0].toJSON().description;
    assert.match(done, /`\[OK\]` \*\*Permissions du bot\*\*/);
    assert.match(done, /`\[OK\]` \*\*Position de mon rôle\*\*/);
    assert.match(done, /`\[OK\]` \*\*Rôles qui ont accès au bot\*\* : <@&r-staff>/);
    assert.match(done, /`\[OK\]` \*\*Salon de logs de modération\*\* : <#logs>/);
    const afterRows = after.components.map((row) => row.toJSON().components);
    assert.deepEqual(afterRows[1][0].default_values, [{ id: 'r-staff', type: 'role' }]);
    assert.deepEqual(afterRows[2][0].default_values, [{ id: 'logs', type: 'channel' }]);
});

test('guide : taille compatible avec Discord et uniquement des commandes qui existent', () => {
    const guild = fakeGuild({ id: 'guide', roles: [role('r1', 'Staff')] });
    getGuildConfig('guide').commandRoleIds = ['r1'];
    const embeds = [...quickStartEmbeds(), accessEmbed(guild)].map((embed) => embed.toJSON());

    for (const embed of embeds) assert.ok(embed.description.length < 4096, embed.title);
    assert.ok(embeds[0].description.length + embeds[1].description.length < 6000);
    assert.match(embeds[2].description, /<@&r1>/);

    const mentioned = new Set(embeds.flatMap((embed) => [...embed.description.matchAll(/`k!([a-z-]+)/g)].map((match) => match[1])));
    assert.ok(mentioned.size > 40);
    for (const name of mentioned) assert.ok(lookupCommand(name), `commande inconnue dans le guide : k!${name}`);
    for (const must of ['permall', 'unpermall', 'setlog', 'reglement', 'prefixe', 'addautorole', 'antispam', 'help']) assert.ok(mentioned.has(must), must);
});

test('publication : essaie le salon suivant si le premier échoue, et cite le préfixe du serveur', async () => {
    const sentTo = [];
    const guild = fakeGuild({
        id: 'post',
        channels: [
            fakeChannel('premier', { position: 0, send: async () => { throw new Error('Missing Access'); } }),
            fakeChannel('second', { position: 1, send: async (payload) => { sentTo.push(payload); return { id: 'msg-second' }; } }),
        ],
    });
    getGuildConfig('post').prefix = '?';

    const sent = await postSetupPanel(guild);
    assert.equal(sent.id, 'msg-second');
    const description = sentTo[0].embeds[0].toJSON().description;
    assert.match(description, /`\?permall @rôle`/);
    assert.doesNotMatch(description, /k!permall/);
    const { setupPanel } = getGuildConfig('post');
    assert.equal(setupPanel.channelId, 'second');
    assert.equal(setupPanel.messageId, 'msg-second');
});

test('arrivée sur un serveur : panneau dans le premier salon, pas de doublon, message privé au propriétaire sinon', async () => {
    Object.defineProperty(client, 'user', { value: { username: 'Kernel' }, configurable: true });

    const sent = [];
    const guild = fakeGuild({ id: 'join', channels: [fakeChannel('bienvenue', { send: async (payload) => { sent.push(payload); return { id: 'm1' }; } })] });
    await onGuildCreate(guild);
    assert.equal(sent.length, 1);
    await onGuildCreate(guild);
    assert.equal(sent.length, 1);

    const dms = [];
    const closed = fakeGuild({ id: 'closed', channels: [fakeChannel('ferme', { canSend: false })] });
    closed.owner.send = async (text) => { dms.push(text); };
    await onGuildCreate(closed);
    assert.equal(dms.length, 1);
    assert.match(dms[0], /k!panneau/);
});

// Fausse interaction de menu ou de bouton.
function interaction({ kind, customId, values = [], userId = 'membre', permissions = [], guild }) {
    const calls = [];
    return {
        calls, customId, values, guild, guildId: guild.id,
        isStringSelectMenu: () => kind === 'string',
        isRoleSelectMenu: () => kind === 'role',
        isChannelSelectMenu: () => kind === 'channel',
        isButton: () => kind === 'button',
        user: { id: userId },
        client: { user: { displayAvatarURL: () => null } },
        member: { permissions: { has: (permission) => permissions.includes(permission) }, roles: { cache: new Set() } },
        reply: async (payload) => calls.push(['reply', payload]),
        update: async (payload) => calls.push(['update', payload]),
        followUp: async (payload) => calls.push(['followUp', payload]),
    };
}
const find = (fake, name) => fake.calls.find(([call]) => call === name)?.[1];

test('menu du guide : démarrage, accès et manuel, en réponse visible par le membre seul', async () => {
    const guild = fakeGuild({ id: 'pages' });

    const start = interaction({ kind: 'string', customId: 'setup_page', values: ['start'], guild });
    assert.equal(await handle(start), true);
    assert.equal(find(start, 'reply').embeds.length, 2);
    assert.equal(find(start, 'reply').flags, EPHEMERAL);

    const access = interaction({ kind: 'string', customId: 'setup_page', values: ['access'], guild });
    await handle(access);
    assert.equal(find(access, 'reply').embeds[0].toJSON().title, 'Accès au bot : qui peut faire quoi');

    const manual = interaction({ kind: 'string', customId: 'setup_page', values: ['help:moderation'], userId: 'curieux', guild });
    await handle(manual);
    const reply = find(manual, 'reply');
    assert.equal(reply.flags, EPHEMERAL);
    assert.match(reply.embeds[0].toJSON().title, /Modération/);
    assert.ok(reply.components[0].toJSON().components[0].custom_id.startsWith('help:curieux:'));

    assert.equal(await handle(interaction({ kind: 'string', customId: 'autre', guild })), false);
});

test('menu des rôles : propriétaire du serveur uniquement, sans @everyone ni rôle d\'intégration', async () => {
    const guild = fakeGuild({ id: 'access', roles: [role('r-mod', 'Modos'), role('r-bot', 'Bot', 1, true), role('access', '@everyone')] });
    const config = getGuildConfig('access');

    const stranger = interaction({ kind: 'role', customId: 'setup_roles', values: ['r-mod'], userId: 'admin', permissions: ['Administrator'], guild });
    await handle(stranger);
    assert.match(find(stranger, 'reply').content, /Seul le propriétaire du serveur/);
    assert.deepEqual(config.commandRoleIds, []);

    const owner = interaction({ kind: 'role', customId: 'setup_roles', values: ['r-mod', 'r-bot', 'access'], userId: OWNER, guild });
    await handle(owner);
    assert.deepEqual(config.commandRoleIds, ['r-mod']);
    assert.ok(find(owner, 'update').embeds);
    assert.match(find(owner, 'followUp').content, /\*\*Modos\*\*/);
    assert.match(find(owner, 'followUp').content, /Ignorés/);

    const clear = interaction({ kind: 'role', customId: 'setup_roles', values: [], userId: OWNER, guild });
    await handle(clear);
    assert.deepEqual(config.commandRoleIds, []);
    assert.match(find(clear, 'followUp').content, /Plus aucun rôle/);
});

test('menu du salon de logs et bouton Actualiser : administrateurs uniquement', async () => {
    const guild = fakeGuild({ id: 'logs', channels: [fakeChannel('logs'), fakeChannel('ferme', { canSend: false })] });
    const config = getGuildConfig('logs');

    const denied = interaction({ kind: 'channel', customId: 'setup_log', values: ['logs'], guild });
    await handle(denied);
    assert.match(find(denied, 'reply').content, /Admin requis/);
    assert.equal(config.logChannelId, null);

    const closed = interaction({ kind: 'channel', customId: 'setup_log', values: ['ferme'], permissions: ['Administrator'], guild });
    await handle(closed);
    assert.match(find(closed, 'reply').content, /Je ne peux pas écrire/);
    assert.equal(config.logChannelId, null);

    const ok = interaction({ kind: 'channel', customId: 'setup_log', values: ['logs'], permissions: ['Administrator'], guild });
    await handle(ok);
    assert.equal(config.logChannelId, 'logs');
    assert.ok(find(ok, 'update').components);

    const refusedRefresh = interaction({ kind: 'button', customId: 'setup_refresh', guild });
    await handle(refusedRefresh);
    assert.match(find(refusedRefresh, 'reply').content, /Admin requis/);
    const refresh = interaction({ kind: 'button', customId: 'setup_refresh', permissions: ['Administrator'], guild });
    await handle(refresh);
    assert.ok(find(refresh, 'update').embeds[0].toJSON().description.includes('`[OK]` **Salon de logs de modération**'));
});

test('k!panneau : republie le panneau (administrateurs)', async () => {
    const sent = [];
    const channel = { id: '123456789012345670', send: async (payload) => { sent.push(payload); return { id: 'm9' }; } };

    const denied = fakeMessage('k!panneau', { authorId: '8000000000000000001', channel });
    await handlePrefixCommand(denied.message, denied.member);
    assert.match(denied.sent[0].content, /Admin requis/);
    assert.equal(sent.length, 0);

    const admin = fakeMessage('k!panneau', { authorId: '8000000000000000002', permissions: ['Administrator'], channel });
    await handlePrefixCommand(admin.message, admin.member);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].components.length, 4);
    assert.match(admin.sent[0].content, /Panneau de configuration publié/);
    assert.equal(getGuildConfig('g1').setupPanel.messageId, 'm9');
});
