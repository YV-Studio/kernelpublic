'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ChannelType, Collection, PermissionFlagsBits: P, PermissionsBitField } = require('discord.js');
const { fakeMessage, ROLE_ID } = require('./helpers');
const { handlePrefixCommand } = require('../src/prefix/dispatcher');
const { getGuildConfig } = require('../src/storage/guildConfig');
const { unsafeText } = require('../src/services/contentFilter');
const schema = require('../src/services/settingsSchema');
const { runDiagnostic } = require('../src/services/diagnostic');
const { updateStar, STAR } = require('../src/services/starboard');
const journal = require('../src/services/journal');
const { detectAbuse, enforceAbuseRules, handleGhostPing } = require('../src/services/abuse');
const voice = require('../src/services/tempVoice');
const { applyVoiceControl } = require('../src/services/tempVoiceControls');
const { applyAction } = require('../src/services/bridge/actions');
const { buildGuildSnapshot } = require('../src/services/bridge/snapshot');
const { SETTINGS, exportSettings, importSettings } = require('../src/services/configImport');

const ID = (n) => String(100000000000000000n + BigInt(n));
const OWNER = ID(1);
const ALL = new PermissionsBitField(PermissionsBitField.All);

// Faux serveur minimal : rôles, salons, membres.
function fakeGuild(id, { roles = [], channels = [], me = ALL } = {}) {
    const guild = {
        id, name: 'S', available: true, ownerId: OWNER, memberCount: 3, afkChannelId: null,
        roles: { cache: new Collection([...roles, { id, name: '@everyone', managed: false, editable: false, position: 0 }].map((r) => [r.id, { managed: false, editable: true, position: 1, name: `r${r.id}`, ...r }])) },
        channels: { cache: new Collection() },
        members: { me: { id: 'bot', permissions: me }, cache: new Collection(), fetch: async () => null },
        iconURL: () => null,
    };
    for (const channel of channels) guild.channels.cache.set(channel.id, { guild, permissionsFor: () => me, isThread: () => false, isTextBased: () => channel.type === ChannelType.GuildText, isVoiceBased: () => channel.type === ChannelType.GuildVoice, ...channel });
    return guild;
}
const text = (id, extra = {}) => ({ id, type: ChannelType.GuildText, name: `t${id}`, ...extra });
const cat = (id) => ({ id, type: ChannelType.GuildCategory, name: `c${id}` });
const vc = (id, extra = {}) => ({ id, type: ChannelType.GuildVoice, name: `v${id}`, ...extra });

// ---------- filtre de contenu ----------

test('filtre : mot interdit, lien et invitation refusés, texte propre accepté', () => {
    const config = getGuildConfig('f1');
    config.bannedWords = ['gros'];
    assert.match(unsafeText(config, 'Salon gros mot'), /mot interdit/);
    assert.match(unsafeText(config, 'viens sur https://exemple.test'), /liens/);
    assert.match(unsafeText(config, 'discord.gg/abcdef'), /liens/);
    assert.equal(unsafeText(config, 'Salon de jeu'), null);
    assert.equal(unsafeText(config, ''), null);
});

test('vocal : nom et statut passent le filtre du serveur', async () => {
    const config = getGuildConfig('f2');
    config.bannedWords = ['interdit'];
    const guild = fakeGuild('f2');
    const channel = { id: ID(50), guild, userLimit: 0, name: 'x', permissionsFor: () => ALL, edit: async () => {}, members: new Collection(), parent: null };
    guild.members.me.permissions = ALL;
    const room = { ownerId: ID(2), mode: 'ouvert', allowed: [], blocked: [], disabled: [], status: '' };
    const name = await applyVoiceControl(channel, room, 'settings', { name: 'salon interdit', limit: 0 });
    assert.match(name.message, /Nom refusé/);
    const status = await applyVoiceControl(channel, room, 'status', { status: 'https://pub.test' });
    assert.match(status.message, /Statut refusé/);
});

// ---------- vocaux : options Pro, délais, limites ----------

function voiceFixture(id, proOptions = {}) {
    const guild = fakeGuild(id, { roles: [{ id: ID(70), name: 'VIP' }] });
    const config = getGuildConfig(id);
    const lobby = { id: ID(60), guild, type: ChannelType.GuildVoice, permissionsFor: () => ALL, parent: null };
    const lobby2 = { id: ID(61), guild, type: ChannelType.GuildVoice, permissionsFor: () => ALL, parent: null };
    guild.channels.cache.set(lobby.id, lobby).set(lobby2.id, lobby2);
    guild.voiceStates = { cache: new Collection() };
    const created = [];
    let n = 0;
    const roomChannel = () => ({ id: ID(80 + n), guild, type: ChannelType.GuildVoice, permissionOverwrites: { set: async () => {} }, delete: async () => {}, members: new Collection() });
    guild.channels.create = async (options) => { created.push(options); const c = { ...roomChannel(), ...options }; n += 1; guild.channels.cache.set(c.id, c); return c; };
    const makeMember = (userId, roleIds = []) => {
        const member = { id: userId, displayName: `P${userId.slice(-2)}`, user: { bot: false }, permissions: ALL, roles: { cache: new Set(roleIds) } };
        member.voice = { setChannel: async (channel) => { guild.voiceStates.cache.set(userId, { member, guild, channelId: channel.id }); } };
        guild.members.cache.set(userId, member);
        return member;
    };
    const join = (member, channelId) => {
        const state = { guild, member, channelId };
        guild.voiceStates.cache.set(member.id, state);
        return voice.handleVoiceChange({ channelId: null }, state, async () => {});
    };
    Object.assign(config.tempVoice, { lobbyId: lobby.id }, proOptions);
    voice.resetCooldowns();
    return { guild, config, lobby, lobby2, created, makeMember, join };
}

test('vocal Pro : modèle de nom, places par défaut ; sans Pro ces options sont ignorées', async () => {
    const pro = voiceFixture('v1', { template: 'Salon de {pseudo}', defaultLimit: 4 });
    pro.config.isPro = true;
    await pro.join(pro.makeMember(ID(10)), pro.lobby.id);
    assert.equal(pro.created[0].name, 'Salon de P10');
    assert.equal(pro.created[0].userLimit, 4);

    const free = voiceFixture('v2', { template: 'Salon de {pseudo}', defaultLimit: 4 });
    free.config.isPro = false;
    await free.join(free.makeMember(ID(11)), free.lobby.id);
    assert.equal(free.created[0].name, 'Vocal de P11');
    assert.equal(free.created[0].userLimit, 0);
});

test('vocal Pro : salon de création supplémentaire (catégorie propre, rôle obligatoire)', async () => {
    const f = voiceFixture('v3');
    f.config.isPro = true;
    f.config.tempVoice.lobbies[f.lobby2.id] = { categoryId: null, template: 'VIP {pseudo}', limit: 2, roleId: ID(70) };
    await f.join(f.makeMember(ID(12)), f.lobby2.id);          // sans le rôle : rien
    assert.equal(f.created.length, 0);
    await f.join(f.makeMember(ID(13), [ID(70)]), f.lobby2.id); // avec le rôle : créé
    assert.equal(f.created[0].name, 'VIP P13');
    assert.equal(f.created[0].userLimit, 2);
    f.config.isPro = false;                                    // plus Pro : le salon supplémentaire ne crée plus rien
    assert.equal(voice.lobbyInfo(f.guild, f.lobby2.id), null);
});

test('vocal : un modèle ou un profil qui ne passe plus le filtre est remplacé par le nom par défaut', async () => {
    const f = voiceFixture('v4', { template: 'Salon {pseudo} interdit' });
    f.config.isPro = true;
    f.config.bannedWords = ['interdit'];
    await f.join(f.makeMember(ID(14)), f.lobby.id);
    assert.equal(f.created[0].name, 'Vocal de P14');
});

test('vocal : délai entre deux créations et maximum de vocaux par serveur', async () => {
    const f = voiceFixture('v5');
    const member = f.makeMember(ID(15));
    await f.join(member, f.lobby.id);
    assert.equal(f.created.length, 1);
    // il quitte, son vocal est supprimé, il revient tout de suite : bloqué par le délai
    delete f.config.tempVoice.rooms[Object.keys(f.config.tempVoice.rooms)[0]];
    await f.join(member, f.lobby.id);
    assert.equal(f.created.length, 1);
    voice.resetCooldowns();
    for (let i = 0; i < 50; i++) f.config.tempVoice.rooms[`full${i}`] = { ownerId: `o${i}` };
    await f.join(f.makeMember(ID(16)), f.lobby.id);
    assert.equal(f.created.length, 1, 'maximum de 50 vocaux atteint');
});

// ---------- schéma des réglages ----------

test('schéma : contrat avec le site (types, clés, longueurs) et rien de secret', () => {
    const types = new Set(['bool', 'int', 'enum', 'text', 'role', 'voice', 'category', 'text-channel']);
    for (const section of schema.publicSchema()) {
        for (const field of section.fields) {
            assert.ok(types.has(field.type), `${field.key} : type ${field.type} inconnu du site`);
            assert.match(field.key, /^[A-Za-z]+(\.[A-Za-z]+){0,2}$/);
            assert.ok(field.key.length <= 40);
            if (field.type === 'int') assert.ok(Number.isInteger(field.min) && Number.isInteger(field.max));
            if (field.type === 'text') assert.ok(field.max > 0 && field.max <= 200);
        }
    }
    JSON.stringify(schema.publicSchema());
    const config = getGuildConfig('s0');
    config.verification.answer = 'secret';
    assert.equal(JSON.stringify(schema.currentValues(config)).includes('secret'), false);
});

test('schéma : refus non Pro, bornes, salon ou rôle inconnu, règles croisées', () => {
    const guild = fakeGuild('s1', { roles: [{ id: ID(71), name: 'Staff' }, { id: ID(72), name: 'Haut', editable: false }], channels: [text(ID(90)), cat(ID(91)), vc(ID(92))] });
    const config = getGuildConfig('s1');
    config.isPro = false;
    assert.match(schema.applySetting(guild, 'tickets.staffRoleId', ID(71)).message, /Pro/);
    config.isPro = true;
    assert.equal(schema.applySetting(guild, 'tickets.staffRoleId', ID(71)).ok, true);
    assert.equal(config.tickets.staffRoleId, ID(71));
    assert.equal(schema.applySetting(guild, 'tickets.staffRoleId', ID(99)).ok, false);
    assert.equal(schema.applySetting(guild, 'tickets.maxPerUser', '9').ok, false);
    assert.equal(schema.applySetting(guild, 'tickets.maxPerUser', '3').ok, true);
    assert.equal(config.tickets.maxPerUser, 3);
    assert.equal(schema.applySetting(guild, 'tickets.categoryId', ID(90)).ok, false, 'un salon texte n\'est pas une catégorie');
    assert.equal(schema.applySetting(guild, 'tickets.categoryId', ID(91)).ok, true);
    assert.equal(schema.applySetting(guild, 'inconnu.truc', 'x').ok, false);
    assert.equal(schema.applySetting(guild, 'verification.mode', 'nimporte').ok, false);

    // vérification : activation seulement avec un rôle que le bot peut donner
    assert.match(schema.applySetting(guild, 'verification.enabled', '1').message, /rôle/);
    assert.match(schema.applySetting(guild, 'verification.roleId', ID(72)).message, /AU-DESSUS/);
    assert.equal(schema.applySetting(guild, 'verification.roleId', ID(71)).ok, true);
    schema.applySetting(guild, 'verification.mode', 'question');
    assert.match(schema.applySetting(guild, 'verification.enabled', '1').message, /question/);
    schema.applySetting(guild, 'verification.mode', 'bouton');
    assert.equal(schema.applySetting(guild, 'verification.enabled', '1').ok, true);
    assert.ok(config.verification.enabledAt > 0);

    // modèle de nom : {pseudo} obligatoire, filtre du serveur
    config.bannedWords = ['interdit'];
    assert.match(schema.applySetting(guild, 'tempVoice.template', 'Salon').message, /pseudo/);
    assert.match(schema.applySetting(guild, 'tempVoice.template', '{pseudo} interdit').message, /interdit/);
    assert.equal(schema.applySetting(guild, 'tempVoice.template', 'Salon de {pseudo}').ok, true);
    assert.equal(schema.applySetting(guild, 'tempVoice.defaultLimit', '0').ok, true);
});

test('tableau de bord : le bot applique un réglage du schéma, journalise, revérifie les droits', async () => {
    const guild = fakeGuild('s2', { channels: [text(ID(93))] });
    const client = { guilds: { cache: new Collection([['s2', guild]]) } };
    guild.id = ID(300);
    client.guilds.cache.clear();
    client.guilds.cache.set(guild.id, guild);
    const config = getGuildConfig(guild.id);
    config.isPro = true;
    const ok = await applyAction(client, { guildId: guild.id, userId: OWNER, field: 'starboard.threshold', value: '5' });
    assert.deepEqual([ok.ok, config.starboard.threshold], [true, 5]);
    assert.match(config.auditLog[0].text, /Tableau de bord : Étoiles nécessaires -> 5/);
    const refused = await applyAction(client, { guildId: guild.id, userId: ID(9), field: 'starboard.threshold', value: '7' });
    assert.equal(refused.ok, false);
    assert.equal(config.starboard.threshold, 5);
    const bad = await applyAction(client, { guildId: guild.id, userId: OWNER, field: 'starboard.threshold', value: '500' });
    assert.equal(bad.ok, false);
});

test('envoi au site : schéma, valeurs, listes et diagnostic, sans la réponse de vérification', () => {
    const guild = fakeGuild(ID(301), { roles: [{ id: ID(73), name: 'R' }], channels: [text(ID(94)), cat(ID(95)), vc(ID(96))] });
    const config = getGuildConfig(guild.id);
    config.verification.answer = 'reponse-secrete';
    const snapshot = buildGuildSnapshot(guild);
    const { schema: sent, config: values, roles, categories, voiceChannels, diag } = snapshot.data;
    assert.ok(sent.length >= 6);
    assert.equal('tickets.staffRoleId' in values, true);
    assert.deepEqual(roles.map((r) => r.id), [ID(73)]);
    assert.equal(categories.length, 1);
    assert.equal(voiceChannels.length, 1);
    assert.ok(Array.isArray(diag));
    assert.equal(JSON.stringify(snapshot).includes('reponse-secrete'), false);
});

// ---------- diagnostic ----------

test('diagnostic : signale ce qui manque, fonction par fonction', () => {
    const me = new PermissionsBitField([P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ManageMessages]);
    const guild = fakeGuild('d1', { roles: [{ id: ID(74), name: 'Vérifié', editable: false }], channels: [text(ID(97)), vc(ID(98))], me });
    const config = getGuildConfig('d1');
    config.isPro = true;
    config.tempVoice.lobbyId = ID(98);
    config.verification = { ...config.verification, enabled: true, roleId: ID(74), kickAfterHours: 24 };
    config.starboard = { ...config.starboard, enabled: true, channelId: ID(97) };
    const results = Object.fromEntries(runDiagnostic(guild).map((r) => [r.feature, r]));
    assert.equal(results['Vocaux temporaires'].state, 'todo');
    assert.ok(results['Vocaux temporaires'].problems.some((line) => /Statut du salon vocal/.test(line)));
    assert.ok(results['Vérification (Pro)'].problems.some((line) => /AU-DESSUS/.test(line)));
    assert.ok(results['Vérification (Pro)'].problems.some((line) => /Expulser/.test(line)));
    assert.equal(results['Starboard (Pro)'].state, 'todo'); // ReadMessageHistory manque
    assert.equal(results['Tickets (Pro)'].state, 'off');
});

test('diagnostic : tout en règle = OK', () => {
    const guild = fakeGuild('d2', { channels: [text(ID(97))] });
    const config = getGuildConfig('d2');
    config.logChannelId = ID(97);
    const results = Object.fromEntries(runDiagnostic(guild).map((r) => [r.feature, r]));
    assert.equal(results['Modération de base'].state, 'ok');
    assert.equal(results['Salon des logs'].state, 'ok');
});

// ---------- starboard ----------

function starFixture(id, { count = 3, authorId = ID(20), nsfw = false } = {}) {
    const sent = [];
    const edits = [];
    const board = text(ID(110), { send: async (payload) => { sent.push(payload); return { id: ID(120 + sent.length) }; }, messages: { fetch: async () => ({ edit: async (payload) => { edits.push(payload); } }) } });
    const guild = fakeGuild(id, { channels: [board] });
    const config = getGuildConfig(id);
    Object.assign(config, { isPro: true });
    Object.assign(config.starboard, { enabled: true, channelId: board.id, threshold: 3, posts: {} });
    const users = new Collection();
    for (let i = 0; i < count; i++) users.set(ID(200 + i), { id: ID(200 + i), bot: false });
    users.set(authorId, { id: authorId, bot: false });  // l'auteur se met une étoile : ne compte pas
    users.set(ID(250), { id: ID(250), bot: true });     // un bot : ne compte pas
    const message = {
        id: ID(130), channelId: ID(111), guild, author: { id: authorId, username: 'a', displayAvatarURL: () => 'https://x.test/a.png' }, member: { displayName: 'A' },
        content: 'bon message', url: 'https://x.test/m', createdAt: new Date(), attachments: new Collection(), channel: { nsfw },
    };
    const reaction = { partial: false, emoji: { name: STAR }, count: users.size, message, users: { fetch: async () => users } };
    return { config, sent, edits, reaction, users };
}

test('starboard : publie au seuil (étoiles de l\'auteur et des bots exclues), puis met à jour', async () => {
    const f = starFixture('st1', { count: 2 });
    assert.equal(await updateStar(f.reaction), false);       // 2 étoiles valables : sous le seuil
    assert.equal(f.sent.length, 0);
    f.users.set(ID(300), { id: ID(300), bot: false });         // 3e étoile valable
    f.reaction.count = f.users.size;
    assert.equal(await updateStar(f.reaction), true);
    assert.equal(f.sent.length, 1);
    assert.match(f.sent[0].content, /\*\*3\*\*/);
    assert.equal(f.config.starboard.posts[ID(130)].count, 3);
    f.users.set(ID(301), { id: ID(301), bot: false });
    f.reaction.count = f.users.size;
    await updateStar(f.reaction);
    assert.equal(f.sent.length, 1, 'pas de seconde publication');
    assert.match(f.edits[0].content, /\*\*4\*\*/);
});

test('starboard : rien si non Pro, désactivé, salon NSFW, mauvais emoji', async () => {
    const off = starFixture('st2');
    off.config.isPro = false;
    assert.equal(await updateStar(off.reaction), false);
    const disabled = starFixture('st3');
    disabled.config.starboard.enabled = false;
    assert.equal(await updateStar(disabled.reaction), false);
    const nsfw = starFixture('st4', { nsfw: true });
    assert.equal(await updateStar(nsfw.reaction), false);
    const wrong = starFixture('st5');
    wrong.reaction.emoji = { name: 'x' };
    assert.equal(await updateStar(wrong.reaction), false);
    assert.equal(off.sent.length + disabled.sent.length + nsfw.sent.length + wrong.sent.length, 0);
});

test('starboard : une rafale d\'étoiles ne publie qu\'une fois', async () => {
    const f = starFixture('st6', { count: 5 });
    await Promise.all([updateStar(f.reaction), updateStar(f.reaction), updateStar(f.reaction)]);
    assert.equal(f.sent.length, 1);
});

// ---------- journal ----------

function journalFixture(id, flags = { messages: true, voice: true, roles: true }) {
    const sent = [];
    const channel = text(ID(140), { send: async (payload) => { sent.push(payload); } });
    const guild = fakeGuild(id, { channels: [channel] });
    const config = getGuildConfig(id);
    Object.assign(config, { isPro: true });
    Object.assign(config.journal, { channelId: channel.id, ...flags });
    return { guild, sent, config };
}
const msg = (guild, over = {}) => ({ id: ID(Math.floor(Math.random() * 1e9)), guild, partial: false, author: { id: ID(21), bot: false }, channel: '#salon', content: 'texte', attachments: new Collection(), url: 'u', createdTimestamp: Date.now(), ...over });

test('journal : message supprimé et modifié enregistrés, bots et doublons de modération ignorés', async () => {
    const f = journalFixture('j1');
    await journal.logDeleted(msg(f.guild, { content: 'perdu' }));
    assert.equal(f.sent.length, 1);
    assert.match(f.sent[0].embeds[0].toJSON().description, /perdu/);

    await journal.logEdited(msg(f.guild, { content: 'avant' }), msg(f.guild, { content: 'après' }));
    assert.equal(f.sent.length, 2);
    await journal.logEdited(msg(f.guild, { content: 'pareil' }), msg(f.guild, { content: 'pareil' })); // seul l'embed a changé
    assert.equal(f.sent.length, 2);

    await journal.logDeleted(msg(f.guild, { author: { id: ID(22), bot: true } }));
    const supprime = msg(f.guild);
    journal.ignoreDeletion(supprime.id);
    await journal.logDeleted(supprime);
    assert.equal(f.sent.length, 2);
});

test('journal : désactivé, non Pro ou sans salon = rien ; au plus 10 entrées par 10 s', async () => {
    const off = journalFixture('j2', { messages: false });
    await journal.logDeleted(msg(off.guild));
    const nopro = journalFixture('j3');
    nopro.config.isPro = false;
    await journal.logDeleted(msg(nopro.guild));
    assert.equal(off.sent.length + nopro.sent.length, 0);

    const flood = journalFixture('j4');
    for (let i = 0; i < 25; i++) await journal.logDeleted(msg(flood.guild));
    assert.equal(flood.sent.length, 10);
});

test('journal : vocal et rôles', async () => {
    const f = journalFixture('j5');
    const member = { user: { bot: false }, toString: () => '<@1>' };
    await journal.logVoice({ channelId: null }, { guild: f.guild, member, channelId: 'c1', channel: '#v1' });
    await journal.logVoice({ channelId: 'c1', channel: '#v1' }, { guild: f.guild, member, channelId: 'c1', channel: '#v1' }); // pas de changement
    assert.equal(f.sent.length, 1);
    const roles = (ids) => ({ cache: new Collection(ids.map((i) => [i, { id: i }])) });
    await journal.logRoles({ partial: false, user: { bot: false }, roles: roles(['a', 'b']) }, { guild: f.guild, roles: roles(['b', 'c']), toString: () => '<@1>' });
    assert.match(f.sent[1].embeds[0].toJSON().description, /\+ <@&c>[\s\S]*- <@&a>/);
});

test('journal : choisir le salon suffit pour écrire, un choix déjà fait est gardé', async () => {
    const f = journalFixture('j6', { channelId: null, messages: false, voice: false, roles: false });
    const choose = async () => {
        const fake = fakeMessage(`k!journal salon <#${ID(140)}>`, { authorId: `6${String(++counter).padStart(17, '0')}`, ...ADMIN });
        fake.message.guild = f.guild;
        fake.message.guildId = f.guild.id;
        await handlePrefixCommand(fake.message, fake.member);
        return said(fake);
    };
    assert.match(await choose(), /Entrées et sorties de vocal : activé/);
    await journal.logVoice({ channelId: 'c1', channel: '#v1' }, { guild: f.guild, member: { user: { bot: false }, toString: () => '<@1>' }, channelId: null });
    assert.match(f.sent[0].embeds[0].toJSON().description, /a quitté #v1/);
    assert.deepEqual([f.config.journal.messages, f.config.journal.voice, f.config.journal.roles], [true, true, true]);
    f.config.journal.messages = false;
    await choose();
    assert.equal(f.config.journal.messages, false);
});

// ---------- anti-abus ----------

const abuseDefaults = () => ({ mentions: { enabled: true, max: 5 }, caps: { enabled: true, percent: 70, minLength: 15 }, emojis: { enabled: true, max: 10 }, ghostPing: true });
const mentions = (users, roles = 0) => ({ users: { size: users }, roles: { size: roles } });

test('anti-abus : mentions, majuscules, emojis', () => {
    const abuse = abuseDefaults();
    assert.equal(detectAbuse({ content: 'salut', mentions: mentions(6) }, abuse)?.kind, 'mentions');
    assert.equal(detectAbuse({ content: 'salut', mentions: mentions(3, 2) }, abuse), null);
    assert.equal(detectAbuse({ content: 'ARRETEZ TOUT DE SUITE MAINTENANT', mentions: mentions(0) }, abuse)?.kind, 'caps');
    assert.equal(detectAbuse({ content: 'OK MERCI', mentions: mentions(0) }, abuse), null, 'trop court');
    assert.equal(detectAbuse({ content: 'Un message normal avec Des Majuscules Ici', mentions: mentions(0) }, abuse), null);
    assert.equal(detectAbuse({ content: 'https://EXEMPLE.TEST/ABCDEFGHIJKLMNOP', mentions: mentions(0) }, abuse), null, 'les liens ne comptent pas');
    assert.equal(detectAbuse({ content: '\u{1F600}'.repeat(11), mentions: mentions(0) }, abuse)?.kind, 'emojis');
    assert.equal(detectAbuse({ content: '<:a:123456789012345678>'.repeat(11), mentions: mentions(0) }, abuse)?.kind, 'emojis');
    assert.equal(detectAbuse({ content: '\u{1F600}'.repeat(11), mentions: mentions(0) }, { ...abuse, emojis: { enabled: false, max: 10 } }), null);
});

function abuseMessage(guild, content, over = {}) {
    const deleted = [];
    const notices = [];
    return {
        deleted, notices,
        message: { id: ID(Math.floor(Math.random() * 1e9)), guild, content, mentions: mentions(0), author: { id: ID(23), bot: false, toString: () => '<@23>' },
            channel: { send: async (t) => { notices.push(t); return { delete: async () => {} }; }, toString: () => '#c' }, delete: async () => { deleted.push(true); }, ...over },
    };
}

test('anti-abus : message supprimé et cas enregistré ; équipe et réglages coupés épargnés', async () => {
    const guild = fakeGuild('a1');
    const config = getGuildConfig('a1');
    config.isPro = true;
    Object.assign(config.abuse.mentions, { enabled: true, max: 3 });
    const member = { permissions: { has: () => false }, roles: { cache: new Set() } };
    const bad = abuseMessage(guild, 'coucou', { mentions: mentions(9) });
    assert.equal(await enforceAbuseRules(bad.message, config, member), 'mentions');
    assert.equal(bad.deleted.length, 1);
    assert.match(bad.notices[0], /trop de mentions/);
    assert.equal(config.modLogs[0].type, 'automod');

    const staff = abuseMessage(guild, 'coucou', { mentions: mentions(9) });
    assert.equal(await enforceAbuseRules(staff.message, config, { permissions: { has: (p) => p === 'ManageMessages' || p === P.ManageMessages }, roles: { cache: new Set() } }), null);
    assert.equal(staff.deleted.length, 0);

    config.abuse.mentions.enabled = false;
    const quiet = abuseMessage(guild, 'coucou', { mentions: mentions(9) });
    assert.equal(await enforceAbuseRules(quiet.message, config, member), null);
});

test('mention fantôme : signalée seulement si mention récente, non supprimée par le bot', async () => {
    const sent = [];
    const channel = { send: async (p) => { sent.push(p); } };
    const config = getGuildConfig('g2x');
    config.isPro = true;
    config.abuse.ghostPing = true;
    const target = { id: ID(30), bot: false };
    const base = { id: ID(31), guild: { id: 'g2x' }, partial: false, author: { id: ID(32), bot: false, toString: () => '<@32>' }, channel, createdTimestamp: Date.now(), mentions: { users: new Collection([[target.id, target]]), roles: new Collection() } };
    assert.equal(await handleGhostPing(base, config), true);
    assert.match(sent[0].content, /mention fantôme/);
    assert.equal(await handleGhostPing({ ...base, id: ID(33), createdTimestamp: Date.now() - 600000 }, config), false);
    journal.ignoreDeletion(ID(34));
    assert.equal(await handleGhostPing({ ...base, id: ID(34) }, config), false);
    assert.equal(await handleGhostPing({ ...base, id: ID(35), mentions: { users: new Collection([[base.author.id, base.author]]), roles: new Collection() } }, config), false);
    config.abuse.ghostPing = false;
    assert.equal(await handleGhostPing({ ...base, id: ID(36) }, config), false);
});

// ---------- commandes ----------

let counter = 0;
const run = async (content, options = {}) => {
    const fake = fakeMessage(content, { authorId: `6${String(++counter).padStart(17, '0')}`, ...options });
    await handlePrefixCommand(fake.message, fake.member);
    return fake;
};
const said = (fake) => [...fake.sent, ...fake.dms].map((p) => p.content || p.embeds?.map((e) => `${e.toJSON().title || ''} ${e.toJSON().description || ''}`).join(' ') || '').join('\n');
const ADMIN = { permissions: ['Administrator'] };

test('commandes Pro : refus sans Pro, sans droits ; réglage et vue avec', async () => {
    const config = getGuildConfig('g1');
    config.isPro = false;
    assert.match(said(await run('k!antiabus ghostping oui', ADMIN)), /Pro/);
    config.isPro = true;
    assert.match(said(await run('k!antiabus ghostping oui')), /Admin requis/);
    await run('k!antiabus ghostping oui', ADMIN);
    assert.equal(config.abuse.ghostPing, true);
    await run('k!antiabus mentions oui 8', ADMIN);
    assert.deepEqual([config.abuse.mentions.enabled, config.abuse.mentions.max], [true, 8]);
    await run('k!antiabus majuscules oui 80', ADMIN);
    assert.deepEqual([config.abuse.caps.enabled, config.abuse.caps.percent], [true, 80]);
    await run('k!antiabus emojis non', ADMIN);
    assert.equal(config.abuse.emojis.enabled, false);
    assert.match(said(await run('k!antiabus voir', ADMIN)), /Mentions fantômes/);

    await run('k!journal type messages oui', ADMIN);
    assert.equal(config.journal.messages, true);
    await run('k!journal type roles oui', ADMIN);
    assert.equal(config.journal.roles, true);
    await run('k!journal type voix non', ADMIN);
    assert.equal(config.journal.voice, false);
    assert.match(said(await run('k!journal voir', ADMIN)), /Salon du journal/);

    await run('k!starboard desactiver', ADMIN);
    assert.equal(config.starboard.enabled, false);
    assert.match(said(await run('k!starboard voir', ADMIN)), /Étoiles nécessaires/);
});

test('k!vocal modele / places / role : réservé Pro, {pseudo} obligatoire, filtre du serveur', async () => {
    const config = getGuildConfig('g1');
    config.tempVoice.lobbyId = ID(400);
    config.isPro = false;
    assert.match(said(await run('k!vocal places 3', ADMIN)), /Pro/);
    config.isPro = true;
    assert.match(said(await run('k!vocal modele "Salon"', ADMIN)), /pseudo/);
    config.bannedWords = ['interdit'];
    assert.match(said(await run('k!vocal modele "{pseudo} interdit"', ADMIN)), /Modèle refusé/);
    await run('k!vocal modele "Salon de {pseudo}"', ADMIN);
    assert.equal(config.tempVoice.template, 'Salon de {pseudo}');
    await run('k!vocal places 4', ADMIN);
    assert.equal(config.tempVoice.defaultLimit, 4);
    await run(`k!vocal role <@&${ROLE_ID}>`, { ...ADMIN, roles: [{ id: ROLE_ID, name: 'VIP', managed: false }] });
    assert.equal(config.tempVoice.creatorRoleId, ROLE_ID);
    await run('k!vocal role', ADMIN);
    assert.equal(config.tempVoice.creatorRoleId, null);
    config.bannedWords = [];
});

// ---------- export et import ----------

test('export : nouveaux réglages inclus, jamais la réponse de vérification ni l\'état en cours', () => {
    const config = getGuildConfig('e1');
    Object.assign(config.verification, { answer: 'secret', enabled: true, enabledAt: 123, question: 'Q ?' });
    config.tickets.open = { c: { userId: 'u' } };
    config.starboard.posts = { m: { postId: 'p' } };
    config.tempVoice.rooms = { r: { ownerId: 'o' } };
    const exported = exportSettings(config);
    for (const key of ['tickets', 'verification', 'starboard', 'journal', 'abuse', 'tempVoice', 'levelVoiceXp', 'levelMultipliers', 'levelNoXpChannels', 'levelNoXpRoles']) assert.ok(key in exported, key);
    const flat = JSON.stringify(exported);
    for (const secret of ['secret', 'enabledAt', '"open"', '"posts"', '"rooms"', '"profiles"']) assert.equal(flat.includes(secret), false, secret);
    assert.equal('enabled' in exported.verification, false);
    assert.deepEqual(Object.keys(exported).sort(), Object.keys(SETTINGS).sort());
});

test('import : valide chaque morceau, fusionne sans écraser le reste, n\'active jamais la vérification', () => {
    const guild = fakeGuild('i1', { roles: [{ id: ID(75), name: 'Staff' }], channels: [text(ID(150)), cat(ID(151)), vc(ID(152))] });
    const config = getGuildConfig('i1');
    config.tickets.counter = 42;
    config.verification.answer = 'garde';
    config.abuse.mentions.enabled = true;
    const result = importSettings({ settings: {
        tickets: { staffRoleId: ID(75), categoryId: ID(151), logChannelId: ID(150), maxPerUser: 2 },
        verification: { roleId: ID(75), mode: 'question', question: 'Q ?', enabled: true, answer: 'hack', minAccountDays: 3 },
        starboard: { channelId: ID(150), threshold: 4 },
        journal: { channelId: ID(150), messages: true },
        abuse: { mentions: { max: 9 }, ghostPing: true },
        tempVoice: { lobbyId: ID(152), template: 'Salon {pseudo}', defaultLimit: 5 },
        levelVoiceXp: true,
        levelMultipliers: { [ID(75)]: 2, [ID(999)]: 3 },
        levelNoXpChannels: [ID(150), ID(888)],
    } }, guild, config);
    assert.deepEqual(config.tickets, { ...config.tickets, staffRoleId: ID(75), categoryId: ID(151), logChannelId: ID(150), maxPerUser: 2, counter: 42 });
    assert.equal(config.verification.enabled, false, 'jamais activée par un import');
    assert.equal(config.verification.answer, 'garde');
    assert.equal(config.verification.minAccountDays, 3);
    assert.equal(config.abuse.mentions.max, 9);
    assert.equal(config.abuse.mentions.enabled, true, 'les autres champs sont gardés');
    assert.equal(config.starboard.threshold, 4);
    assert.equal(config.tempVoice.template, 'Salon {pseudo}');
    assert.deepEqual(config.levelMultipliers, { [ID(75)]: 2 });
    assert.deepEqual(config.levelNoXpChannels, [ID(150)]);
    assert.ok(result.refused.some((entry) => entry.key === 'levelMultipliers'));
    assert.ok(result.refused.some((entry) => entry.key === 'levelNoXpChannels'));
});

test('import : un salon du mauvais type ou un rôle inconnu est refusé', () => {
    const guild = fakeGuild('i2', { channels: [text(ID(160)), vc(ID(161))] });
    const config = getGuildConfig('i2');
    const result = importSettings({ settings: { tickets: { categoryId: ID(160) }, tempVoice: { lobbyId: ID(160) }, journal: { channelId: ID(161) }, verification: { roleId: ID(777) } } }, guild, config);
    assert.equal(result.applied.length, 0);
    assert.deepEqual(result.refused.map((entry) => entry.key).sort(), ['journal', 'tempVoice', 'tickets', 'verification']);
});

test('configuration d\'un ancien serveur : les nouveaux réglages arrivent désactivés', () => {
    const config = getGuildConfig('old1');
    assert.equal(config.starboard.enabled, false);
    assert.equal(config.journal.channelId, null);
    assert.equal(config.abuse.mentions.enabled, false);
    assert.equal(config.abuse.mentions.max, 5);
    assert.deepEqual(config.tempVoice.lobbies, {});
    assert.equal(config.tempVoice.template, null);
});
