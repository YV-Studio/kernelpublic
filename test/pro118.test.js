'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection } = require('discord.js');
const { fakeMessage, ROLE_ID, GUILD_OWNER_ID } = require('./helpers');
const { handlePrefixCommand } = require('../src/prefix/dispatcher');
const { getGuildConfig } = require('../src/storage/guildConfig');
const levels = require('../src/services/levels');
const tickets = require('../src/services/tickets');
const verification = require('../src/services/verification');
const ticketButtons = require('../src/interactions/tickets');
const verifButtons = require('../src/interactions/verification');

let counter = 0;
const run = async (content, options = {}) => {
    const fake = fakeMessage(content, { authorId: `5${String(++counter).padStart(17, '0')}`, ...options });
    await handlePrefixCommand(fake.message, fake.member);
    return fake;
};
const text = (fake) => [...fake.sent, ...fake.dms].map((p) => p.content || p.embeds?.map((e) => e.toJSON().description || e.toJSON().title).join(' ')).join('\n');
const ADMIN = { permissions: ['Administrator'] };
const roleObj = (id, extra = {}) => ({ id, name: `role-${id}`, managed: false, editable: true, position: 1, ...extra });
const member = (id, roleIds = [], extra = {}) => ({ id, user: { id, bot: false, username: `u${id}`, createdTimestamp: Date.now() - 400 * 86400000 }, roles: { cache: new Set(roleIds) }, permissions: { has: () => false }, ...extra });

// ---------- Niveaux ----------

test('multiplicateur : le meilleur rôle compte, jamais plus que le maximum', () => {
    const config = getGuildConfig('lv1');
    config.levelMultipliers = { a: 1.5, b: 2, c: 99 };
    assert.equal(levels.xpMultiplier(config, member('m', [])), 1);
    assert.equal(levels.xpMultiplier(config, member('m', ['a'])), 1.5);
    assert.equal(levels.xpMultiplier(config, member('m', ['a', 'b'])), 2);
    assert.equal(levels.xpMultiplier(config, member('m', ['c'])), 5);
});

test('salons et rôles sans XP : salon, catégorie et fil parent', () => {
    const config = getGuildConfig('lv2');
    config.levelNoXpChannels = ['cat1', 'chan2'];
    config.levelNoXpRoles = ['nor'];
    assert.equal(levels.isExcludedFromXp(config, member('m'), { id: 'x', parentId: 'cat1' }), true);
    assert.equal(levels.isExcludedFromXp(config, member('m'), { id: 'chan2' }), true);
    assert.equal(levels.isExcludedFromXp(config, member('m'), { id: 'x', parentId: 'y', parent: { parentId: 'cat1' } }), true);
    assert.equal(levels.isExcludedFromXp(config, member('m'), { id: 'ok', parentId: 'ok2' }), false);
    assert.equal(levels.isExcludedFromXp(config, member('m', ['nor']), { id: 'ok' }), true);
});

test('XP de discussion : multiplicateur appliqué, salon exclu = rien', async () => {
    const config = getGuildConfig('lv3');
    config.levelMultipliers = { vip: 5 };
    const m = { ...member('u1', ['vip']), guild: { roles: { cache: new Map() } } };
    const realRandom = Math.random;
    Math.random = () => 0; // XP de base minimal
    try {
        await levels.grantChatXp(config, m, { id: 'c1' });
        const base = config.levelXp.u1;
        assert.equal(base >= 5 * require('../src/config').levels.minXp, true);
        config.levelNoXpChannels = ['c2'];
        delete config.lastLevelMessageXp.u1;
        assert.equal(await levels.grantChatXp(config, m, { id: 'c2' }), null);
        assert.equal(config.levelXp.u1, base);
    } finally { Math.random = realRandom; }
});

test('vocal : seulement à plusieurs humains, ni sourds, pas dans le salon AFK', () => {
    const mk = (members, afk = 'afk') => ({ id: 'v1', guild: { afkChannelId: afk }, members: new Collection(members.map((x) => [x.id, x])) });
    const human = (id, deaf = false) => ({ id, user: { bot: false }, voice: { deaf } });
    assert.deepEqual(levels.voiceEarners(mk([human('a')])).length, 0);
    assert.deepEqual(levels.voiceEarners(mk([human('a'), { id: 'bot', user: { bot: true }, voice: {} }])).length, 0);
    assert.deepEqual(levels.voiceEarners(mk([human('a'), human('b')])).map((x) => x.id), ['a', 'b']);
    assert.deepEqual(levels.voiceEarners(mk([human('a'), human('b', true)])).map((x) => x.id), ['a']);
    assert.equal(levels.voiceEarners({ ...mk([human('a'), human('b')]), id: 'afk' }).length, 0);
});

test('classement : tri, niveau et place', () => {
    const config = getGuildConfig('lv4');
    config.levelXp = { a: 10, b: 500, c: 200, d: 0 };
    assert.deepEqual(levels.rankMembers(config).map((x) => x.userId), ['b', 'c', 'a']);
    assert.equal(levels.positionOf(config, 'c'), 2);
    assert.equal(levels.positionOf(config, 'd'), null);
});

test('k!leaderboard : réservé Pro, niveaux désactivés, puis affichage', async () => {
    const config = getGuildConfig('g1');
    Object.assign(config, { isPro: false, levelsEnabled: true, levelXp: {} });
    assert.match(text(await run('k!leaderboard')), /Pro/);
    config.isPro = true;
    assert.match(text(await run('k!leaderboard')), /encore gagné/);
    config.levelXp = { '111': 300, '222': 20 };
    assert.match(text(await run('k!leaderboard')), /<@111>.*niveau/s);
    config.levelsEnabled = false;
    assert.match(text(await run('k!leaderboard')), /désactivés/);
    config.levelsEnabled = true;
});

test('k!levels vocal / multiplicateur / sansxp_role : réglages enregistrés', async () => {
    const config = getGuildConfig('g1');
    config.isPro = true;
    const roles = [roleObj(ROLE_ID)];
    await run('k!levels vocal oui', ADMIN);
    assert.equal(config.levelVoiceXp, true);
    await run('k!levels vocal non', ADMIN);
    assert.equal(config.levelVoiceXp, false);

    await run(`k!levels multiplicateur <@&${ROLE_ID}> 1.5`, { ...ADMIN, roles });
    assert.equal(config.levelMultipliers[ROLE_ID], 1.5);
    await run(`k!levels multiplicateur <@&${ROLE_ID}>`, { ...ADMIN, roles });
    assert.equal(ROLE_ID in config.levelMultipliers, false);

    await run(`k!levels sansxp_role <@&${ROLE_ID}>`, { ...ADMIN, roles });
    assert.deepEqual(config.levelNoXpRoles, [ROLE_ID]);
    await run(`k!levels sansxp_role <@&${ROLE_ID}>`, { ...ADMIN, roles });
    assert.deepEqual(config.levelNoXpRoles, []);
});

test('k!levels : un membre sans droit ne règle rien', async () => {
    const config = getGuildConfig('g1');
    await run('k!levels vocal oui');
    assert.equal(config.levelVoiceXp, false);
});

// ---------- Tickets ----------

function fakeGuild({ channels = [], roles = [], createFails = false } = {}) {
    const created = [];
    const channelCache = new Collection(channels.map((c) => [c.id, c]));
    return {
        created,
        id: 'g9', name: 'Serveur', ownerId: GUILD_OWNER_ID, client: { user: { id: 'bot1' } },
        roles: { cache: new Collection(roles.map((r) => [r.id, r])) },
        members: { cache: new Collection() },
        channels: {
            cache: channelCache,
            create: async (options) => {
                if (createFails) throw new Error('Missing Permissions');
                const channel = { id: `tk${created.length + 1}`, sent: [], send: async (p) => { channel.sent.push(p); return {}; }, ...options };
                created.push(options);
                channelCache.set(channel.id, channel);
                return channel;
            },
        },
    };
}

test('ticket : refusé tant que le staff n\'est pas réglé', async () => {
    const config = getGuildConfig('tk1');
    const result = await tickets.openTicket(fakeGuild(), member('u1'), config);
    assert.match(result.error, /pas encore configurés/);
});

test('ticket : ouverture, permissions du salon, limite par membre, salon supprimé oublié', async () => {
    const config = getGuildConfig('tk2');
    config.tickets.staffRoleId = 'staff';
    const guild = fakeGuild({ roles: [roleObj('staff')] });
    const first = await tickets.openTicket(guild, member('u1'), config);
    assert.equal(first.channel.id, 'tk1');
    assert.equal(first.channel.name, 'ticket-0001');
    const overwrites = guild.created[0].permissionOverwrites;
    assert.equal(overwrites.find((o) => o.id === 'g9').deny.length, 1);           // @everyone ne voit pas
    assert.equal(overwrites.some((o) => o.id === 'u1'), true);                   // le créateur oui
    assert.equal(overwrites.some((o) => o.id === 'staff'), true);                // le staff oui
    assert.equal(config.tickets.open.tk1.userId, 'u1');
    assert.equal(first.channel.sent[0].allowedMentions.roles[0], 'staff');

    const again = await tickets.openTicket(guild, member('u1'), config);
    assert.match(again.error, /déjà un ticket ouvert/);
    const other = await tickets.openTicket(guild, member('u2'), config);
    assert.equal(other.channel.name, 'ticket-0002');

    guild.channels.cache.delete('tk1'); // supprimé à la main
    const third = await tickets.openTicket(guild, member('u1'), config);
    assert.equal(Boolean(third.channel), true);
    assert.equal('tk1' in config.tickets.open, false);
});

test('ticket : échec de création = message clair, rien d\'enregistré', async () => {
    const config = getGuildConfig('tk3');
    config.tickets.staffRoleId = 'staff';
    const result = await tickets.openTicket(fakeGuild({ roles: [roleObj('staff')], createFails: true }), member('u1'), config);
    assert.match(result.error, /Gérer les salons/);
    assert.deepEqual(config.tickets.open, {});
});

test('ticket : qui peut fermer', () => {
    const config = getGuildConfig('tk4');
    config.tickets.staffRoleId = 'staff';
    const ticket = { userId: 'u1' };
    assert.equal(tickets.canClose(member('u1'), config, ticket), true);
    assert.equal(tickets.canClose(member('u2', ['staff']), config, ticket), true);
    assert.equal(tickets.canClose(member('u3'), config, ticket), false);
    assert.equal(tickets.canClose(member('u4', [], { permissions: { has: (p) => p === 'ManageChannels' } }), config, ticket), true);
});

test('ticket : fermeture = transcription dans le journal, salon supprimé, pas de double fermeture', async () => {
    const config = getGuildConfig('tk5');
    config.tickets = { ...config.tickets, staffRoleId: 'staff', logChannelId: 'log', open: { tk1: { userId: 'u1', number: 7, openedAt: Date.now() } } };
    const logged = [];
    const log = { id: 'log', isTextBased: () => true, send: async (p) => { logged.push(p); } };
    const messages = [
        { createdTimestamp: 2000, content: 'deuxième', author: { id: 'u2', username: 'staff' }, attachments: new Map() },
        { createdTimestamp: 1000, content: 'premier', author: { id: 'u1', username: 'membre' }, attachments: new Map([['a', { url: 'https://x.test/f.png' }]]) },
    ];
    let deleted = false;
    const channel = {
        id: 'tk1', guild: { id: 'tk5', channels: { cache: new Collection([['log', log]]) } },
        messages: { fetch: async () => new Collection(messages.map((m, i) => [String(i), m])) },
        send: async () => ({}), delete: async () => { deleted = true; },
    };
    const first = await tickets.closeTicket(channel, { id: 'u2' }, config);
    assert.deepEqual(first, { logged: true, messages: 2 });
    assert.equal(await tickets.closeTicket(channel, { id: 'u2' }, config), null);
    const body = logged[0].files[0].attachment.toString('utf8');
    assert.ok(body.indexOf('premier') < body.indexOf('deuxième'), 'du plus ancien au plus récent');
    assert.match(body, /\[fichier\] https:\/\/x\.test\/f\.png/);
    assert.equal(logged[0].files[0].name, 'ticket-0007.txt');
    await new Promise((resolve) => setTimeout(resolve, 5200));
    assert.equal(deleted, true);
    assert.equal('tk1' in getGuildConfig('tk5').tickets.open, false);
});

function button(customId, { guild, user = member('u1'), channelId = 'tk1' } = {}) {
    const calls = [];
    return {
        calls, customId, guild, member: user, user: { id: user.id }, channelId,
        isButton: () => true,
        deferReply: async () => calls.push(['defer']),
        editReply: async (p) => calls.push(['edit', p]),
        reply: async (p) => calls.push(['reply', p]),
        update: async (p) => calls.push(['update', p]),
        channel: { id: channelId },
    };
}

test('bouton ticket : non Pro = refusé', async () => {
    const config = getGuildConfig('tk6');
    config.isPro = false;
    const interaction = button(tickets.OPEN_ID, { guild: fakeGuild() });
    interaction.guild.id = 'tk6';
    assert.equal(await ticketButtons.handle(interaction), true);
    assert.match(interaction.calls[0][1].content, /Pro/);
});

test('bouton fermer : un autre membre est refusé, le créateur reçoit la confirmation', async () => {
    const config = getGuildConfig('tk7');
    config.tickets.open = { tk1: { userId: 'u1', number: 1, openedAt: 1 } };
    const guild = { ...fakeGuild(), id: 'tk7' };
    const stranger = button(tickets.CLOSE_ID, { guild, user: member('u9') });
    await ticketButtons.handle(stranger);
    assert.match(stranger.calls[0][1].content, /Seul le créateur/);
    const owner = button(tickets.CLOSE_ID, { guild, user: member('u1') });
    await ticketButtons.handle(owner);
    assert.match(owner.calls[0][1].content, /Fermer ce ticket/);
    const elsewhere = button(tickets.CLOSE_ID, { guild, user: member('u1'), channelId: 'autre' });
    await ticketButtons.handle(elsewhere);
    assert.match(elsewhere.calls[0][1].content, /pas un ticket/);
});

test('k!ticket config : réservé aux administrateurs Pro, refuse @everyone, affiche l\'état', async () => {
    const config = getGuildConfig('g1');
    config.isPro = false;
    assert.match(text(await run('k!ticket config', ADMIN)), /Pro/);
    config.isPro = true;
    assert.match(text(await run('k!ticket config')), /Admin requis/);
    assert.match(text(await run('k!ticket config', ADMIN)), /Rôle du staff/);
    const roles = [roleObj(ROLE_ID)];
    await run(`k!ticket config role:<@&${ROLE_ID}> maximum:3`, { ...ADMIN, roles });
    assert.equal(config.tickets.staffRoleId, ROLE_ID);
    assert.equal(config.tickets.maxPerUser, 3);
});

// ---------- Vérification ----------

test('vérification : réponse sans accent ni majuscule acceptée', () => {
    const config = getGuildConfig('vf1');
    config.verification.answer = 'Éléphant';
    assert.equal(verification.answerMatches(config, ' elephant '), true);
    assert.equal(verification.answerMatches(config, 'girafe'), false);
    config.verification.answer = null;
    assert.equal(verification.answerMatches(config, ''), false);
});

test('vérification : âge minimum du compte', () => {
    const config = getGuildConfig('vf2');
    const young = { createdTimestamp: Date.now() - 2 * 86400000 };
    assert.equal(verification.daysToWait(config, young), 0); // pas d'âge minimum
    config.verification.minAccountDays = 7;
    assert.equal(verification.daysToWait(config, young), 5);
    assert.equal(verification.daysToWait(config, { createdTimestamp: Date.now() - 30 * 86400000 }), 0);
});

function verifInteraction({ kind = 'button', guildId, user, answer = '' }) {
    const calls = [];
    const added = [];
    const role = roleObj('verified');
    const m = { ...user, guild: { roles: { cache: new Map([['verified', role]]) } } };
    m.roles = { cache: user.roles.cache, add: async (r) => { added.push(r.id); } };
    return {
        calls, added,
        customId: kind === 'button' ? verification.BUTTON_ID : verification.MODAL_ID,
        isButton: () => kind === 'button', isModalSubmit: () => kind === 'modal',
        guild: { id: guildId, roles: { cache: new Map([['verified', role]]) } },
        member: m, user: { id: user.id, createdTimestamp: user.user.createdTimestamp },
        fields: { getTextInputValue: () => answer },
        reply: async (p) => calls.push(['reply', p]),
        showModal: async (modal) => calls.push(['modal', modal]),
    };
}

test('vérification par bouton : rôle donné, pas deux fois, refusé si inactive ou non Pro', async () => {
    const config = getGuildConfig('vf3');
    Object.assign(config, { isPro: true });
    Object.assign(config.verification, { enabled: true, roleId: 'verified', mode: 'bouton' });
    const ok = verifInteraction({ guildId: 'vf3', user: member('u1') });
    await verifButtons.handle(ok);
    assert.deepEqual(ok.added, ['verified']);
    const again = verifInteraction({ guildId: 'vf3', user: member('u1', ['verified']) });
    await verifButtons.handle(again);
    assert.match(again.calls[0][1].content, /déjà vérifié/);
    config.verification.enabled = false;
    const off = verifInteraction({ guildId: 'vf3', user: member('u2') });
    await verifButtons.handle(off);
    assert.match(off.calls[0][1].content, /pas active/);
    assert.deepEqual(off.added, []);
});

test('vérification : compte trop récent = pas de rôle', async () => {
    const config = getGuildConfig('vf4');
    Object.assign(config, { isPro: true });
    Object.assign(config.verification, { enabled: true, roleId: 'verified', minAccountDays: 7 });
    const young = member('u1', [], { user: { id: 'u1', bot: false, createdTimestamp: Date.now() - 86400000 } });
    const i = verifInteraction({ guildId: 'vf4', user: young });
    await verifButtons.handle(i);
    assert.match(i.calls[0][1].content, /trop récent/);
    assert.deepEqual(i.added, []);
});

test('vérification par question : formulaire, bonne et mauvaise réponses, blocage après 3 essais', async () => {
    const config = getGuildConfig('vf5');
    Object.assign(config, { isPro: true });
    Object.assign(config.verification, { enabled: true, roleId: 'verified', mode: 'question', question: 'Couleur du ciel ?', answer: 'Bleu' });
    const open = verifInteraction({ guildId: 'vf5', user: member('u1') });
    await verifButtons.handle(open);
    assert.equal(open.calls[0][0], 'modal');
    assert.ok(open.calls[0][1].toJSON().components[0].components[0].label.length <= 45);

    for (let n = 0; n < 3; n++) {
        const wrong = verifInteraction({ kind: 'modal', guildId: 'vf5', user: member('u1'), answer: 'rouge' });
        await verifButtons.handle(wrong);
        assert.match(wrong.calls[0][1].content, /Mauvaise réponse/);
    }
    const blocked = verifInteraction({ kind: 'modal', guildId: 'vf5', user: member('u1'), answer: 'bleu' });
    await verifButtons.handle(blocked);
    assert.match(blocked.calls[0][1].content, /Trop de mauvaises/);
    assert.deepEqual(blocked.added, []);

    const good = verifInteraction({ kind: 'modal', guildId: 'vf5', user: member('u2'), answer: ' BLEU ' });
    await verifButtons.handle(good);
    assert.deepEqual(good.added, ['verified']);
});

test('expulsion des non vérifiés : seulement ceux arrivés après l\'activation, jamais bots ni admins', async () => {
    const config = getGuildConfig('vf6');
    const now = Date.now();
    Object.assign(config, { isPro: true });
    Object.assign(config.verification, { enabled: true, roleId: 'verified', kickAfterHours: 24, enabledAt: now - 100 * 3600000 });
    const kicked = [];
    const mk = (id, hoursAgo, extra = {}) => ({
        id, user: { bot: false }, roles: { cache: new Set() }, joinedTimestamp: now - hoursAgo * 3600000,
        permissions: { has: () => false }, kickable: true,
        send: async () => {}, kick: async () => { kicked.push(id); }, ...extra,
    });
    const guild = {
        id: 'vf6', name: 'S', ownerId: 'owner', roles: { cache: new Map([['verified', roleObj('verified')]]) }, channels: { cache: new Collection() },
        members: { cache: new Collection([
            ['late', mk('late', 30)],                                                  // non vérifié depuis 30 h : expulsé
            ['recent', mk('recent', 2)],                                               // arrivé il y a 2 h : on attend
            ['before', mk('before', 200)],                                             // arrivé AVANT l'activation : jamais touché
            ['done', mk('done', 30, { roles: { cache: new Set(['verified']) } })],     // vérifié
            ['bot', mk('bot', 30, { user: { bot: true } })],
            ['admin', mk('admin', 30, { permissions: { has: () => true } })],
            ['owner', mk('owner', 30)],
        ]) },
    };
    assert.equal(await verification.kickUnverified(guild, config), 1);
    assert.deepEqual(kicked, ['late']);
    config.isPro = false;
    assert.equal(await verification.kickUnverified(guild, config), 0); // plus Pro : plus rien
});

test('raid + compte récent + vérification active = expulsé ; sans raid = laissé tranquille', async () => {
    const config = getGuildConfig('vf7');
    Object.assign(config, { isPro: true });
    Object.assign(config.verification, { enabled: true, roleId: 'verified', minAccountDays: 7 });
    let kicked = 0;
    const young = { user: { bot: false, tag: 'x#0', createdTimestamp: Date.now() - 86400000 }, guild: { id: 'vf7', name: 'S', channels: { cache: new Collection() } }, send: async () => {}, kick: async () => { kicked++; } };
    assert.equal(await verification.rejectYoungDuringRaid(young, config), false); // pas de raid
    config.raidLock = { until: Date.now() + 60000 };
    assert.equal(await verification.rejectYoungDuringRaid(young, config), true);
    assert.equal(kicked, 1);
    const old = { ...young, user: { ...young.user, createdTimestamp: Date.now() - 60 * 86400000 } };
    assert.equal(await verification.rejectYoungDuringRaid(old, config), false);
    config.raidLock = null;
});

test('k!verification : config active, question privée, panneau exige l\'activation', async () => {
    const config = getGuildConfig('g1');
    Object.assign(config, { isPro: true });
    const roles = [roleObj(ROLE_ID)];
    assert.match(text(await run('k!verification panneau', ADMIN)), /Active d'abord/);
    assert.match(text(await run('k!verification config', ADMIN)), /./); // rôle obligatoire : erreur lisible
    await run(`k!verification config <@&${ROLE_ID}> age:3 expulsion:12`, { ...ADMIN, roles });
    assert.equal(config.verification.enabled, true);
    assert.equal(config.verification.minAccountDays, 3);
    assert.equal(config.verification.kickAfterHours, 12);
    assert.ok(config.verification.enabledAt > 0);
    const voir = await run('k!verification voir', ADMIN);
    assert.equal(voir.dms.length, 1, 'la vue est envoyée en message privé');
    assert.match(text({ sent: [], dms: voir.dms }), /activée/);
    await run('k!verification question "Ciel ?" bleu', ADMIN);
    assert.equal(config.verification.answer, 'bleu');
    assert.doesNotMatch(text(await run('k!verification voir', ADMIN)), /bleu/);
    await run('k!verification desactiver', ADMIN);
    assert.equal(config.verification.enabled, false);
});

test('config par défaut : tout désactivé, aucun changement pour les serveurs existants', () => {
    const config = getGuildConfig('fresh');
    assert.equal(config.levelVoiceXp, false);
    assert.equal(config.verification.enabled, false);
    assert.equal(config.tickets.staffRoleId, null);
    assert.deepEqual(config.levelMultipliers, {});
});
