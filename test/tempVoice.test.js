'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {
    ChannelType, Collection, OverwriteType, PermissionFlagsBits: P, PermissionsBitField, REST,
} = require('discord.js');
const { BOT_ID, USER_ID, ROLE_ID, fakeMessage } = require('./helpers');
const voice = require('../src/services/tempVoice');
const { handle, refreshPanel } = require('../src/interactions/tempVoice');
const { handlePrefixCommand } = require('../src/prefix/dispatcher');
const { applyAction } = require('../src/services/bridge/actions');
const { ensureEmojis } = require('../src/services/emojis');
const { applyVoiceControl, describeSaves } = require('../src/services/tempVoiceControls');
const { getGuildConfig } = require('../src/storage/guildConfig');
const { runDiagnostic } = require('../src/services/diagnostic');
const { tempVoice: limits } = require('../src/config');

const MEMBER_ID = '666666666666666666';
const LOBBY_ID = '333333333333333333';
const ROOM_ID = '444444444444444444';
const GUILD_ID = '777777777777777777';

function fixture(guildId = GUILD_ID) {
    const perms = new PermissionsBitField(PermissionsBitField.All);
    const bot = { id: BOT_ID, permissions: perms };
    const guild = {
        id: guildId, available: true,
        members: { me: bot, cache: new Collection() },
        voiceStates: { cache: new Collection() },
        channels: { cache: new Collection() },
    };
    const user = { id: USER_ID, user: { bot: false }, displayName: 'Test', permissions: perms };
    const guest = { id: MEMBER_ID, user: { bot: false }, permissions: perms };
    guild.members.cache.set(user.id, user).set(guest.id, guest);
    const lobby = { id: LOBBY_ID, guild, type: ChannelType.GuildVoice, permissionsFor: () => perms };
    const roomChannel = {
        id: ROOM_ID, guild, type: ChannelType.GuildVoice, name: 'Vocal de Test', userLimit: 0,
        get members() {
            return guild.members.cache.filter(member => guild.voiceStates.cache.get(member.id)?.channelId === ROOM_ID);
        },
        permissionOverwrites: { set: async () => {} },
        delete: async () => { guild.channels.cache.delete(ROOM_ID); },
        setName: async name => { roomChannel.name = name; },
    };
    // Faux Discord : reçoit la requête PATCH du salon, permissions en texte comme dans la vraie API.
    roomChannel.client = { rest: { put: async () => {}, patch: async (route, { body }) => {
        assert.equal(route, '/channels/' + ROOM_ID);
        assert.equal('name' in body, false, 'un changement sans nouveau nom ne doit pas compter comme un renommage');
        if (body.permission_overwrites) await roomChannel.permissionOverwrites.set(body.permission_overwrites.map(entry => ({ ...entry, allow: BigInt(entry.allow), deny: BigInt(entry.deny) })));
        JSON.stringify(body);
    } } };
    const created = [];
    const place = (member, channelId) => {
        const state = { guild, member, channelId };
        guild.voiceStates.cache.set(member.id, state);
        return state;
    };
    user.voice = { setChannel: async channel => place(user, channel.id) };
    guild.channels.cache.set(LOBBY_ID, lobby);
    guild.channels.create = async options => {
        created.push(options);
        guild.channels.cache.set(ROOM_ID, roomChannel);
        return roomChannel;
    };
    return { guild, user, guest, lobby, roomChannel, created, place };
}

test('site : changer le modèle renomme les vocaux automatiques ouverts et conserve les noms personnalisés', async () => {
    const { guild, user, roomChannel } = fixture('811111111111111111');
    guild.ownerId = user.id;
    const config = getGuildConfig(guild.id);
    config.isPro = true;
    config.tempVoice.lobbyId = LOBBY_ID;
    guild.channels.cache.set(ROOM_ID, roomChannel);
    config.tempVoice.rooms[ROOM_ID] = { ownerId: user.id, lobbyId: LOBBY_ID };
    roomChannel.setName = async name => { roomChannel.name = name; };
    const client = { guilds: { cache: new Collection([[guild.id, guild]]) } };
    const change = value => applyAction(client, { guildId: guild.id, userId: user.id, field: 'tempVoice.template', value });
    assert.equal((await change('Salon de {pseudo}')).ok, true);
    assert.equal(config.tempVoice.template, 'Salon de {pseudo}');
    assert.equal(roomChannel.name, 'Salon de Test');
    assert.equal((await change('Discussion {pseudo}')).ok, true);
    assert.equal(roomChannel.name, 'Discussion Test');
    roomChannel.name = 'Nom personnel';
    assert.equal((await change('Salon {pseudo}')).ok, true);
    assert.equal(roomChannel.name, 'Nom personnel');
    roomChannel.name = 'Salon Test';
    roomChannel.setName = async () => { throw new Error('Missing Permissions'); };
    const failed = await change('Vocal {pseudo}');
    assert.equal(failed.ok, false);
    assert.match(failed.message, /Modèle enregistré/);
    roomChannel.setName = async name => { roomChannel.name = name; };
    assert.equal(config.tempVoice.template, 'Vocal {pseudo}');
});

test('vocal privé retire les exceptions héritées et garde les accès autorisés', () => {
    const { guild } = fixture();
    const allow = new PermissionsBitField([P.ViewChannel, P.Connect, P.Speak]);
    const overwrite = (id, type) => ({ id, type, allow, deny: new PermissionsBitField() });
    const base = new PermissionsBitField([P.ViewChannel, P.Connect, P.Speak]);
    const category = {
        permissionsFor: () => base,
        permissionOverwrites: { cache: new Collection([
            [ROLE_ID, overwrite(ROLE_ID, OverwriteType.Role)],
            [MEMBER_ID, overwrite(MEMBER_ID, OverwriteType.Member)],
        ]) },
    };
    const result = voice.buildOverwrites(guild, category, {
        ownerId: USER_ID, mode: 'prive', allowed: [], blocked: [MEMBER_ID], disabled: ['micro'],
    });
    const perms = new Collection(result.map(entry => [entry.id, entry]));
    assert.equal(perms.get(guild.id).deny, P.ViewChannel | P.Connect | P.Speak);
    assert.equal(perms.get(ROLE_ID).allow, 0n);
    assert.equal(perms.get(MEMBER_ID).allow, 0n);
    assert.equal(perms.get(MEMBER_ID).deny, P.Connect);
    assert.equal(perms.get(USER_ID).allow, P.ViewChannel | P.Connect | P.Speak);
    assert.equal((perms.get(BOT_ID).allow & P.ManageRoles), 0n);
});

test('entrée, transfert automatique et suppression du vocal vide', async () => {
    const { guild, user, guest, roomChannel, created, place } = fixture();
    const settings = voice.settingsFor(guild);
    settings.lobbyId = LOBBY_ID;
    const panels = [];
    const show = async (channel, room) => panels.push([channel.id, room.ownerId]);
    const left = place(user, null);
    const arrived = place(user, LOBBY_ID);

    await Promise.all([voice.handleVoiceChange(left, arrived, show), voice.handleVoiceChange(left, arrived, show)]);
    assert.equal(created.length, 1);
    assert.equal(created[0].type, ChannelType.GuildVoice);
    assert.equal(guild.voiceStates.cache.get(USER_ID).channelId, ROOM_ID);
    assert.equal(voice.controlledRoom(guild, MEMBER_ID, ROOM_ID), null);
    assert.ok(voice.controlledRoom(guild, USER_ID, ROOM_ID));

    place(guest, ROOM_ID);
    await voice.handleVoiceChange({ channelId: ROOM_ID }, place(user, null), show);
    assert.equal(settings.rooms[ROOM_ID].ownerId, MEMBER_ID);
    assert.deepEqual(panels, [[ROOM_ID, USER_ID], [ROOM_ID, MEMBER_ID]]);

    await voice.handleVoiceChange({ channelId: roomChannel.id }, place(guest, null), show);
    assert.equal(settings.rooms[ROOM_ID], undefined);
    assert.ok(guild.channels.cache.has(LOBBY_ID));
});

test('membre coincé dans le salon de création : repris tout seul, sans vocal en double ni boucle', async () => {
    const { guild, user, created, place } = fixture('722222222222222222');
    voice.settingsFor(guild).lobbyId = LOBBY_ID;
    const retry = () => { voice.resetCooldowns(); return voice.retryLobbies([guild], async () => {}); };
    const move = user.voice.setChannel;

    user.voice.setChannel = async () => { throw new Error('panne'); };
    place(user, LOBBY_ID);
    await retry();
    assert.equal(guild.channels.cache.has(ROOM_ID), false, 'aucun vocal vide après un échec');
    user.voice.setChannel = move;
    await retry();
    assert.equal(guild.voiceStates.cache.get(user.id).channelId, ROOM_ID);
    await retry();
    assert.equal(created.length, 2, 'un membre servi n\'est plus repris');

    // Membre fantôme : Discord répond qu'il n'est plus en vocal.
    voice.settingsFor(guild).rooms = {};
    place(user, LOBBY_ID);
    user.voice.setChannel = async () => { throw Object.assign(new Error('not connected'), { code: 40032 }); };
    await retry();
    await retry();
    assert.equal(created.length, 3, 'un seul essai pour un membre fantôme');
    assert.ok(limits.createCooldownMs < 5000);
});

test('un déplacement Discord refusé ne laisse aucun salon vide', async () => {
    const { guild, user, place } = fixture('788888888888888888');
    const settings = voice.settingsFor(guild);
    settings.lobbyId = LOBBY_ID;
    user.voice.setChannel = async () => { throw new Error('Discord refuse le déplacement'); };

    await assert.rejects(
        voice.handleVoiceChange({ channelId: null }, place(user, LOBBY_ID), async () => {}),
        /Discord refuse le déplacement/,
    );
    assert.deepEqual(settings.rooms, {});
    assert.equal(guild.channels.cache.has(ROOM_ID), false);
});

test('le panneau envoie des composants valides et refuse les clics hors vocal', async () => {
    const { guild, user, roomChannel, place } = fixture('799999999999999999');
    voice.settingsFor(guild).lobbyId = LOBBY_ID;
    roomChannel.send = async payload => {
        const embed = payload.embeds[0].toJSON();
        assert.equal(embed.title, 'Vocal de Test');
        assert.equal(embed.author.name, 'Kernel · Contrôleur vocal');
        assert.ok(embed.fields.some(field => field.name === 'Liste blanche' && field.inline));
        assert.deepEqual(payload.components.map(item => item.toJSON().components.length), [3, 3, 3, 3, 3]);
        return { id: 'panel' };
    };
    await voice.handleVoiceChange({ channelId: null }, place(user, LOBBY_ID), refreshPanel);
    assert.equal(voice.settingsFor(guild).rooms[ROOM_ID].panelId, 'panel');

    const messages = [];
    await handle({
        guild, user, customId: 'tempvoice:' + ROOM_ID + ':prive', channelId: LOBBY_ID,
        reply: async payload => messages.push(payload.content),
    });
    assert.match(messages[0], /Seul son propriétaire/);
    assert.equal(voice.settingsFor(guild).rooms[ROOM_ID].mode, 'ouvert');
});

test('la commande préfixée configure un salon existant et se désactive', async () => {
    const { guild, lobby } = fixture('700000000000000000');
    const { message, member, sent } = fakeMessage('k!vocal config salon:<#' + LOBBY_ID + '>', { permissions: ['Administrator'] });
    message.guild = guild;
    message.guildId = guild.id;
    guild.channels.fetch = async () => lobby;
    await handlePrefixCommand(message, member);
    assert.equal(voice.settingsFor(guild).lobbyId, LOBBY_ID);
    assert.match(sent[0].content, /Salon de création/);

    message.content = 'k!vocal desactiver';
    await handlePrefixCommand(message, member);
    assert.equal(voice.settingsFor(guild).lobbyId, null);
});

test('les boutons appliquent puis réutilisent un profil sauvegardé', async () => {
    const { guild, user, roomChannel, created, place } = fixture('711111111111111111');
    const settings = voice.settingsFor(guild);
    settings.lobbyId = LOBBY_ID;
    const show = async () => {};
    const applied = [];
    const feedback = [];
    roomChannel.permissionOverwrites.set = async overwrites => applied.push(overwrites);
    await voice.handleVoiceChange({ channelId: null }, place(user, LOBBY_ID), show);
    const click = action => handle({
        guild, user, channelId: ROOM_ID, customId: 'tempvoice:' + ROOM_ID + ':' + action,
        deferReply: async () => {}, editReply: async payload => feedback.push(payload.content),
    });
    await click('ferme');
    assert.equal(applied[0].find(entry => entry.id === guild.id).deny, P.Connect);
    roomChannel.name = 'Salon de jeu';
    roomChannel.userLimit = 5;
    const menus = [];
    const pick = (action, value) => handle({
        guild, user, channelId: ROOM_ID, customId: 'tempvoice:' + ROOM_ID + ':' + action, values: [value],
        deferUpdate: async () => {}, editReply: async payload => feedback.push(payload.content),
    });
    await handle({ guild, user, channelId: ROOM_ID, customId: 'tempvoice:' + ROOM_ID + ':sauver', reply: async payload => menus.push(payload) });
    assert.match(menus[0].content, /emplacement/);
    assert.equal(menus[0].components[0].toJSON().components[0].options.length, 3);
    await pick('confirmer-sauver', '2');
    assert.match(feedback[1], /Sauvegarde 2 enregistrée/);

    await voice.handleVoiceChange({ channelId: ROOM_ID }, place(user, null), show);
    voice.resetCooldowns();
    await voice.handleVoiceChange({ channelId: null }, place(user, LOBBY_ID), show);
    assert.equal(created[1].name, 'Salon de jeu');
    assert.equal(created[1].userLimit, 5);
    assert.equal(settings.rooms[ROOM_ID].mode, 'ferme');
});

test('le site voit seulement les vocaux que le membre possède et occupe', async () => {
    const { guild, user, guest, place } = fixture('722222222222222222');
    const client = { guilds: { cache: new Collection([[guild.id, guild]]) } };
    voice.settingsFor(guild).lobbyId = LOBBY_ID;
    await voice.handleVoiceChange({ channelId: null }, place(user, LOBBY_ID), async () => {});
    place(guest, ROOM_ID);
    const request = (userId, op, data = {}) => applyAction(client, {
        field: 'voice', guildId: guild.id, userId, createdAt: Math.floor(Date.now() / 1000),
        value: { op, roomId: ROOM_ID, data },
    });

    const own = await request(USER_ID, 'listRooms');
    assert.equal(own.data.rooms[0].roomId, ROOM_ID);
    assert.deepEqual(own.data.rooms[0].present.map(member => member.id), [MEMBER_ID]);
    assert.deepEqual((await request(MEMBER_ID, 'listRooms')).data.rooms, []);
    assert.equal((await request(MEMBER_ID, 'mode', { mode: 'prive' })).ok, false);

    const transfer = await request(USER_ID, 'transfer', { memberId: MEMBER_ID });
    assert.equal(transfer.ok, true);
    assert.deepEqual(transfer.data.rooms, []);
    assert.equal((await request(USER_ID, 'mode', { mode: 'prive' })).ok, false);
    assert.equal((await request(MEMBER_ID, 'mode', { mode: 'prive' })).data.rooms[0].mode, 'prive');

    place(guest, null);
    assert.deepEqual((await request(MEMBER_ID, 'listRooms')).data.rooms, []);
    assert.equal((await request(MEMBER_ID, 'mode', { mode: 'ouvert' })).ok, false);
});

test('le bot refuse les demandes web expirées et les purges sans confirmation', async () => {
    const { guild, user, place } = fixture('733333333333333333');
    const client = { guilds: { cache: new Collection([[guild.id, guild]]) } };
    voice.settingsFor(guild).lobbyId = LOBBY_ID;
    await voice.handleVoiceChange({ channelId: null }, place(user, LOBBY_ID), async () => {});
    const action = {
        field: 'voice', guildId: guild.id, userId: USER_ID,
        createdAt: Math.floor(Date.now() / 1000) - 50,
        value: { op: 'purge', roomId: ROOM_ID, data: { confirmed: true } },
    };
    assert.match((await applyAction(client, action)).message, /expirée/);
    action.createdAt += 50;
    action.value.data.confirmed = false;
    assert.match((await applyAction(client, action)).message, /Confirme/);
    action.value = { op: 'settings', roomId: ROOM_ID, data: { name: 'Nouveau nom', limit: -1 } };
    assert.equal((await applyAction(client, action)).ok, false);
    action.value.data.limit = 4;
    assert.equal((await applyAction(client, action)).data.rooms[0].limit, 4);
});

test('le menu applique les nouveaux réglages sans bloquer le chat pour Kernel ou la liste blanche', async () => {
    const { guild, user, guest, roomChannel, place } = fixture('744444444444444444');
    const settings = voice.settingsFor(guild);
    settings.lobbyId = LOBBY_ID;
    const show = async () => {};
    let overwrites;
    roomChannel.permissionOverwrites.set = async entries => { overwrites = entries; };
    await voice.handleVoiceChange({ channelId: null }, place(user, LOBBY_ID), show);
    settings.rooms[ROOM_ID].allowed.push(guest.id);

    const interaction = (action, props) => ({
        guild, user, channelId: ROOM_ID, customId: 'tempvoice:' + ROOM_ID + ':' + action, ...props,
    });
    let menu;
    await handle(interaction('media', { reply: async payload => { menu = payload.components[0].toJSON().components[0]; } }));
    assert.deepEqual(menu.options.map(option => option.value), [
        'micro', 'pushToTalk', 'video', 'sons', 'chat', 'invitations', 'activites',
    ]);
    for (const key of ['chat', 'pushToTalk', 'invitations', 'activites']) {
        await handle(interaction('audio-video', { values: [key], deferUpdate: async () => {}, editReply: async () => {} }));
    }
    const blocked = P.UseVAD | P.SendMessages | P.CreateInstantInvite | P.UseEmbeddedActivities;
    assert.equal(overwrites.find(entry => entry.id === guild.id).deny, blocked);
    assert.equal(overwrites.find(entry => entry.id === BOT_ID).allow & P.SendMessages, P.SendMessages);
    assert.equal(overwrites.find(entry => entry.id === MEMBER_ID).allow & blocked, blocked);
});

test('une ancienne publication reçoit le nouveau panneau une seule fois', async () => {
    const { guild, roomChannel, user, place } = fixture('755555555555555555');
    const settings = voice.settingsFor(guild);
    settings.lobbyId = LOBBY_ID;
    await voice.handleVoiceChange({ channelId: null }, place(user, LOBBY_ID), async () => {});
    settings.rooms[ROOM_ID].panelId = 'ancienne-publication';
    let edits = 0;
    roomChannel.messages = { edit: async (id, payload) => {
        assert.equal(id, 'ancienne-publication');
        assert.equal(payload.embeds[0].toJSON().fields[4].name, 'Statut vocal');
        edits++;
    } };
    await voice.reconcileAll([guild], refreshPanel);
    await voice.reconcileAll([guild], refreshPanel);
    assert.equal(edits, 1);
});

test('la déconnexion ciblée demande confirmation et revérifie le membre', async () => {
    const { guild, user, guest, place } = fixture('766666666666666666');
    const settings = voice.settingsFor(guild);
    settings.lobbyId = LOBBY_ID;
    await voice.handleVoiceChange({ channelId: null }, place(user, LOBBY_ID), async () => {});
    place(guest, ROOM_ID);
    guest.permissions = new PermissionsBitField([P.Connect]);
    let currentVoice = ROOM_ID;
    let disconnects = 0;
    guest.voice = {
        get channelId() { return currentVoice; },
        disconnect: async () => { disconnects++; },
    };

    const prefix = 'tempvoice:' + ROOM_ID + ':';
    const input = { guild, channelId: ROOM_ID, user, reply: async () => {}, editReply: async () => {}, deferUpdate: async () => {} };
    let confirmation;
    await handle({
        ...input, customId: prefix + 'choisir-deconnexion', values: [MEMBER_ID],
        update: async payload => { confirmation = payload.components[0].toJSON().components[0].custom_id; },
    });
    assert.equal(confirmation, prefix + 'confirmer-deconnexion:' + MEMBER_ID);
    currentVoice = LOBBY_ID;
    await handle({ ...input, customId: confirmation });
    assert.equal(disconnects, 0);
    currentVoice = ROOM_ID;
    settings.rooms[ROOM_ID].allowed.push(MEMBER_ID);
    await handle({ ...input, customId: confirmation });
    assert.equal(disconnects, 0);
    settings.rooms[ROOM_ID].allowed = [];
    await handle({ ...input, customId: confirmation });
    assert.equal(disconnects, 1);
});

test('le panneau réutilise les emojis installés et garde les boutons utilisables sans les autres', async () => {
    const { guild, user, roomChannel, place } = fixture('777777777777777778');
    const settings = voice.settingsFor(guild);
    settings.lobbyId = LOBBY_ID;
    let visible;
    roomChannel.send = async payload => {
        visible = payload.components.map(item => item.toJSON().components);
        return { id: 'panel' };
    };
    await voice.handleVoiceChange({ channelId: null }, place(user, LOBBY_ID), refreshPanel);
    assert.equal(visible[0][0].emoji, undefined);

    const emojis = ['voice_open', 'help_setup', 'voice_mic', 'voice_load', 'voice_delete', 'voice_reset'].map((name, index) => ({
        name, id: String(100 + index).padEnd(18, '0'), animated: false,
    }));
    await ensureEmojis({ application: { emojis: { fetch: async () => emojis } } });

    let updates = 0;
    roomChannel.messages = { edit: async (_id, payload) => {
        updates++;
        visible = payload.components.map(item => item.toJSON().components);
    } };
    await voice.reconcileAll([guild], refreshPanel);
    assert.equal(visible[0][0].emoji.name, 'voice_open');
    assert.equal(visible[0][1].emoji, undefined);
    assert.equal(visible[1][0].emoji.name, 'help_setup');
    assert.equal(visible[3][2].emoji.name, 'voice_reset');
    assert.equal(visible[4][1].emoji.name, 'voice_load');
    assert.equal(visible[4][2].emoji.name, 'voice_delete');
    await voice.reconcileAll([guild], refreshPanel);
    assert.equal(updates, 1);

    let options;
    await handle({
        guild, user, channelId: ROOM_ID, customId: 'tempvoice:' + ROOM_ID + ':media',
        reply: async payload => { options = payload.components[0].toJSON().components[0].options; },
    });
    assert.equal(options.find(option => option.value === 'micro').emoji.name, 'voice_mic');
});

// ----- Trois sauvegardes, réinitialiser, supprimer les sauvegardes -----

function saveFixture(guildId) {
    const f = fixture(guildId);
    voice.settingsFor(f.guild).lobbyId = LOBBY_ID;
    voice.resetCooldowns();
    return f;
}
async function openRoom(f) {
    await voice.handleVoiceChange({ channelId: null }, f.place(f.user, LOBBY_ID), async () => {});
    return voice.controlledRoom(f.guild, USER_ID, ROOM_ID);
}
async function leaveAndRejoin(f) {
    await voice.handleVoiceChange({ channelId: ROOM_ID }, f.place(f.user, null), async () => {});
    voice.resetCooldowns();
    return openRoom(f);
}
const control = (current, op, data) => applyVoiceControl(current.channel, current.room, op, data);

test('trois sauvegardes : indépendantes, la dernière sert aux prochains vocaux, charger change l\'emplacement actif', async () => {
    const f = saveFixture('810000000000000001');
    let current = await openRoom(f);
    f.roomChannel.name = 'Salon A'; f.roomChannel.userLimit = 2;
    assert.equal((await control(current, 'save', { slot: 1 })).ok, true);
    f.roomChannel.name = 'Salon B'; f.roomChannel.userLimit = 5;
    await control(current, 'mode', { mode: 'ferme' });
    await control(current, 'save', { slot: 3 });
    f.roomChannel.name = 'Salon C'; f.roomChannel.userLimit = 0;
    await control(current, 'mode', { mode: 'prive' });
    await control(current, 'save', { slot: 2 });

    const saves = describeSaves(f.guild, USER_ID);
    assert.deepEqual(saves.map(entry => entry.empty), [false, false, false]);
    assert.deepEqual(saves.map(entry => entry.active), [false, true, false]);
    assert.match(saves[0].summary, /Salon A · 2 places · /);
    assert.match(saves[2].summary, /Salon B · 5 places · /);

    current = await leaveAndRejoin(f);                       // le prochain vocal reprend la sauvegarde 2
    assert.equal(f.created.at(-1).name, 'Salon C');
    assert.equal(current.room.mode, 'prive');

    const loaded = await control(current, 'load', { slot: 1 });
    assert.equal(loaded.ok, true);
    assert.deepEqual([f.roomChannel.name, f.roomChannel.userLimit, current.room.mode], ['Salon A', 2, 'ouvert']);
    assert.deepEqual(describeSaves(f.guild, USER_ID).map(entry => entry.active), [true, false, false]);
    current = await leaveAndRejoin(f);                       // et maintenant la 1
    assert.equal(f.created.at(-1).name, 'Salon A');
});

test('sauvegarde : l\'ancien profil unique devient l\'emplacement 1', async () => {
    const f = saveFixture('810000000000000002');
    voice.settingsFor(f.guild).profiles[USER_ID] = { name: 'Ancien salon', limit: 3, mode: 'ferme', disabled: [] };
    assert.deepEqual(describeSaves(f.guild, USER_ID).map(entry => entry.empty), [false, true, true]);
    const current = await openRoom(f);
    assert.equal(f.created[0].name, 'Ancien salon');
    assert.equal(f.created[0].userLimit, 3);
    assert.equal(current.room.mode, 'ferme');
});

test('sauvegarde : emplacement invalide, emplacement vide, nom refusé par le filtre', async () => {
    const f = saveFixture('810000000000000003');
    const current = await openRoom(f);
    for (const slot of [0, 4, 1.5, '2', null]) assert.equal((await control(current, 'save', { slot })).ok, false, String(slot));
    assert.match((await control(current, 'load', { slot: 2 })).message, /vide/);
    assert.equal((await control(current, 'load', { slot: 9 })).ok, false);

    await control(current, 'save', { slot: 1 });
    getGuildConfig(f.guild.id).bannedWords = ['interdit'];
    voice.profileOf(f.guild, USER_ID).slots[0].name = 'Un salon interdit';
    assert.match((await control(current, 'load', { slot: 1 })).message, /refusé/);
    getGuildConfig(f.guild.id).bannedWords = [];
});

test('supprimer les saves : confirmation obligatoire, tout est effacé, les prochains vocaux sont par défaut', async () => {
    const f = saveFixture('810000000000000004');
    let current = await openRoom(f);
    f.roomChannel.name = 'Salon A';
    await control(current, 'save', { slot: 1 });
    await control(current, 'save', { slot: 2 });
    assert.equal((await control(current, 'clearSaves', {})).ok, false);
    assert.equal(describeSaves(f.guild, USER_ID).filter(entry => !entry.empty).length, 2);

    const result = await control(current, 'clearSaves', { confirmed: true });
    assert.match(result.message, /2 sauvegarde\(s\) supprimée/);
    assert.deepEqual(describeSaves(f.guild, USER_ID).map(entry => entry.empty), [true, true, true]);
    assert.equal(f.roomChannel.name, 'Salon A', 'le vocal actuel ne change pas');

    f.roomChannel.name = 'Vocal de Test';
    current = await leaveAndRejoin(f);
    assert.equal(f.created.at(-1).name, 'Vocal de Test');
    assert.match((await control(current, 'clearSaves', { confirmed: true })).message, /aucune sauvegarde/);
});

test('réinitialiser : confirmation obligatoire, nom, places, accès, listes, restrictions et statut remis à zéro', async () => {
    const f = saveFixture('810000000000000005');
    const current = await openRoom(f);
    Object.assign(current.room, { mode: 'prive', allowed: [MEMBER_ID], blocked: [], disabled: ['micro'], status: 'En live' });
    f.roomChannel.name = 'Mon salon'; f.roomChannel.userLimit = 7;
    await control(current, 'save', { slot: 1 });

    assert.equal((await control(current, 'reset', {})).ok, false);
    assert.equal(current.room.mode, 'prive');

    const done = await control(current, 'reset', { confirmed: true });
    assert.equal(done.ok, true);
    assert.deepEqual([current.room.mode, current.room.allowed, current.room.blocked, current.room.disabled, current.room.status], ['ouvert', [], [], [], '']);
    assert.deepEqual([f.roomChannel.name, f.roomChannel.userLimit], ['Vocal de Test', 0]);
    assert.equal(describeSaves(f.guild, USER_ID)[0].empty, false, 'les sauvegardes ne sont pas touchées');
});

test('réinitialiser : reprend le modèle et les places du salon de création (Pro)', async () => {
    const f = saveFixture('810000000000000006');
    const config = getGuildConfig(f.guild.id);
    Object.assign(config, { isPro: true });
    Object.assign(config.tempVoice, { template: 'Salon de {pseudo}', defaultLimit: 4 });
    const current = await openRoom(f);
    f.roomChannel.name = 'Autre nom'; f.roomChannel.userLimit = 9;
    await control(current, 'reset', { confirmed: true });
    assert.deepEqual([f.roomChannel.name, f.roomChannel.userLimit], ['Salon de Test', 4]);
});

test('réinitialiser : un statut impossible à effacer est signalé sans tout annuler', async () => {
    const f = saveFixture('810000000000000007');
    f.roomChannel.client.rest.put = async () => { throw new Error('Missing Permissions'); };
    const current = await openRoom(f);
    current.room.status = 'En live';
    const done = await control(current, 'reset', { confirmed: true });
    assert.equal(done.ok, true);
    assert.match(done.message, /statut n’a pas pu être effacé/);
    assert.equal(current.room.mode, 'ouvert');
});

test('boutons : Sauvegarder, Charger, Réinitialiser et Supprimer les saves demandent le bon choix ou la confirmation', async () => {
    const f = saveFixture('810000000000000008');
    const current = await openRoom(f);
    const replies = [];
    const click = action => handle({
        guild: f.guild, user: f.user, channelId: ROOM_ID, customId: 'tempvoice:' + ROOM_ID + ':' + action,
        reply: async payload => replies.push(payload),
    });
    await click('charger');
    assert.match(replies.at(-1).content, /aucune sauvegarde/);
    await click('effacer-saves');
    assert.match(replies.at(-1).content, /aucune sauvegarde/);

    await control(current, 'save', { slot: 2 });
    await click('charger');
    const loadOptions = replies.at(-1).components[0].toJSON().components[0].options;
    assert.deepEqual(loadOptions.map(option => option.value), ['2'], 'seuls les emplacements remplis');
    await click('effacer-saves');
    assert.match(replies.at(-1).content, /Supprimer tes 1 sauvegarde/);
    assert.equal(replies.at(-1).components[0].toJSON().components[0].custom_id, 'tempvoice:' + ROOM_ID + ':confirmer-effacer');
    await click('reinitialiser');
    assert.match(replies.at(-1).content, /Réinitialiser ce vocal/);
    assert.equal(replies.at(-1).components[0].toJSON().components[0].custom_id, 'tempvoice:' + ROOM_ID + ':confirmer-reinit');
});

test('boutons : confirmer la réinitialisation et la suppression agit vraiment ; un autre membre n\'a aucun droit', async () => {
    const f = saveFixture('810000000000000009');
    const current = await openRoom(f);
    await control(current, 'save', { slot: 1 });
    current.room.mode = 'ferme';
    const feedback = [];
    const confirm = (action, who = f.user) => handle({
        guild: f.guild, user: who, channelId: ROOM_ID, customId: 'tempvoice:' + ROOM_ID + ':' + action,
        deferUpdate: async () => {}, editReply: async payload => feedback.push(payload.content), reply: async payload => feedback.push(payload.content),
    });
    await confirm('confirmer-reinit', f.guest);
    assert.match(feedback.at(-1), /Seul son propriétaire/);
    assert.equal(current.room.mode, 'ferme');

    await confirm('confirmer-reinit');
    assert.match(feedback.at(-1), /Vocal réinitialisé/);
    assert.equal(current.room.mode, 'ouvert');
    await confirm('confirmer-effacer');
    assert.match(feedback.at(-1), /1 sauvegarde\(s\) supprimée/);
    assert.equal(describeSaves(f.guild, USER_ID).every(entry => entry.empty), true);
});

test('site : les 3 emplacements sont visibles et sauver, charger, réinitialiser, supprimer passent par le bot', async () => {
    const f = saveFixture('810000000000000010');
    const client = { guilds: { cache: new Collection([[f.guild.id, f.guild]]) } };
    await openRoom(f);
    const request = (op, data = {}) => applyAction(client, {
        field: 'voice', guildId: f.guild.id, userId: USER_ID, createdAt: Math.floor(Date.now() / 1000),
        value: { op, roomId: ROOM_ID, data },
    });
    const listed = await request('listRooms');
    assert.equal(listed.data.rooms[0].saves.length, 3);
    assert.equal(listed.data.rooms[0].saves.every(entry => entry.empty), true);

    f.roomChannel.name = 'Depuis le site';
    assert.equal((await request('save', { slot: 3 })).data.rooms[0].saves[2].empty, false);
    f.roomChannel.name = 'Autre';
    assert.equal((await request('load', { slot: 3 })).ok, true);
    assert.equal(f.roomChannel.name, 'Depuis le site');
    assert.equal((await request('reset', {})).ok, false);
    assert.equal((await request('reset', { confirmed: true })).ok, true);
    assert.equal(f.roomChannel.name, 'Vocal de Test');
    assert.equal((await request('clearSaves', { confirmed: true })).data.rooms[0].saves.every(entry => entry.empty), true);
});

// ----- Renommage des vocaux ouverts quand le modèle change -----

test('modèle : salon de création supplémentaire, propriétaire parti, salon d\'un autre salon de création laissés tranquilles', async () => {
    const f = saveFixture('820000000000000001');
    const config = getGuildConfig(f.guild.id);
    Object.assign(config, { isPro: true });
    const EXTRA = '820000000000000099';
    config.tempVoice.lobbies[EXTRA] = { categoryId: null, template: 'Ancien {pseudo}', limit: 0, roleId: null };
    f.guild.channels.cache.set(ROOM_ID, f.roomChannel);
    f.roomChannel.name = 'Ancien Test';
    f.roomChannel.setName = async name => { f.roomChannel.name = name; };
    config.tempVoice.rooms[ROOM_ID] = { ownerId: USER_ID, lobbyId: EXTRA };

    config.tempVoice.lobbies[EXTRA].template = 'Nouveau {pseudo}';
    const done = await voice.renameOpenRooms(f.guild, 'Ancien {pseudo}', EXTRA);
    assert.deepEqual(done, { pending: false, failures: [] });
    assert.equal(f.roomChannel.name, 'Nouveau Test');

    // le salon de création principal n'a rien à voir avec ce vocal
    f.roomChannel.name = 'Ancien Test';
    assert.deepEqual((await voice.renameOpenRooms(f.guild, 'Ancien {pseudo}', LOBBY_ID)).failures, []);
    assert.equal(f.roomChannel.name, 'Ancien Test');

    // propriétaire parti du serveur : ignoré, pas une erreur
    f.guild.members.cache.delete(USER_ID);
    f.guild.members.fetch = async () => { throw new Error('Unknown Member'); };
    assert.deepEqual(await voice.renameOpenRooms(f.guild, 'Ancien {pseudo}', EXTRA), { pending: false, failures: [] });
});

test('modèle depuis le site : un renommage trop lent ne bloque pas la confirmation, il continue en arrière-plan', async () => {
    const f = saveFixture('820000000000000002');
    f.guild.ownerId = f.user.id;
    const config = getGuildConfig(f.guild.id);
    Object.assign(config, { isPro: true });
    config.tempVoice.lobbyId = LOBBY_ID;
    f.guild.channels.cache.set(ROOM_ID, f.roomChannel);
    config.tempVoice.rooms[ROOM_ID] = { ownerId: f.user.id, lobbyId: LOBBY_ID };
    let renamedAt = 0;
    f.roomChannel.setName = name => new Promise(resolve => setTimeout(() => { f.roomChannel.name = name; renamedAt = Date.now(); resolve(); }, 300));
    const slow = await voice.renameOpenRooms(f.guild, null, LOBBY_ID, { waitMs: 20 });
    assert.deepEqual([slow.pending, slow.failures], [false, []], 'rien à renommer : pas de modèle changé');

    config.tempVoice.template = 'Salon de {pseudo}';
    const started = Date.now();
    const result = await voice.renameOpenRooms(f.guild, null, LOBBY_ID, { waitMs: 20 });
    assert.equal(result.pending, true);
    assert.ok(Date.now() - started < 250, 'la confirmation n\'attend pas la fin du renommage');
    assert.equal(f.roomChannel.name, 'Vocal de Test');
    await new Promise(resolve => setTimeout(resolve, 400));
    assert.equal(f.roomChannel.name, 'Salon de Test', 'le renommage a bien fini en arrière-plan');
    assert.ok(renamedAt > 0);
});

// ----- Limite de renommage de Discord et vocaux non créés -----

test('renommage limité par Discord : les autres vocaux, les places et les permissions ne sont pas bloqués', async () => {
    const received = [];
    let renames = 0;
    const server = http.createServer((req, res) => {
        let raw = '';
        req.on('data', part => { raw += part; });
        req.on('end', () => {
            const body = JSON.parse(raw);
            const limited = 'name' in body && ++renames === 2; // le 2e renommage est refusé pendant 2 s
            received.push(Object.keys(body)[0] + (limited ? ' (429)' : ''));
            res.writeHead(limited ? 429 : 200, {
                'content-type': 'application/json', 'x-ratelimit-bucket': 'b', 'x-ratelimit-limit': '50', 'x-ratelimit-remaining': '40',
                'x-ratelimit-reset-after': '0.1', ...(limited ? { 'retry-after': '2' } : {}),
            });
            res.end(JSON.stringify(limited ? { message: 'limite', retry_after: 2, global: false } : { id: ROOM_ID }));
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const rest = new REST({ api: 'http://127.0.0.1:' + server.address().port }).setToken('test');
    const previousWait = limits.renameWaitMs;
    limits.renameWaitMs = 100;
    try {
        const f = saveFixture('830000000000000001');
        const current = await openRoom(f);
        f.roomChannel.client = { rest };
        f.roomChannel.setName = async name => { await rest.patch('/channels/' + ROOM_ID, { body: { name } }); f.roomChannel.name = name; };
        const run = (op, data) => voice.serialize(f.guild.id, () => control(current, op, data));
        assert.equal((await run('settings', { name: 'Un', limit: 0 })).message, 'Nom et places mis à jour.');

        const started = Date.now();
        assert.match((await run('settings', { name: 'Deux', limit: 3 })).message, /le nouveau nom arrivera/);
        assert.equal(f.roomChannel.userLimit, 3);
        assert.equal((await run('mode', { mode: 'ferme' })).ok, true);
        // Le vocal vidé est supprimé et un nouveau est créé, sans attendre la fin de la limite.
        await leaveAndRejoin(f);
        assert.equal(f.created.length, 2);
        assert.ok(Date.now() - started < 1200, 'bloqué ' + (Date.now() - started) + ' ms');
        assert.deepEqual(received, ['name', 'user_limit', 'name (429)', 'permission_overwrites']);

        await new Promise(resolve => setTimeout(resolve, 2300));
        assert.equal(received.at(-1), 'name', 'le renommage finit tout seul');
    } finally {
        limits.renameWaitMs = previousWait;
        server.closeAllConnections();
        server.close();
    }
});

test('vocal non créé : la raison est gardée, montrée par le diagnostic, puis oubliée après une réussite', async () => {
    const f = saveFixture('830000000000000002');
    const create = f.guild.channels.create;
    f.guild.channels.create = async () => { throw new Error('Missing Permissions'); };
    await assert.rejects(openRoom(f), /Missing Permissions/);
    assert.match(voice.lastProblem(f.guild).reason, /Missing Permissions/);
    const line = () => runDiagnostic(f.guild).find(entry => entry.feature === 'Vocaux temporaires').problems.join('\n');
    f.guild.roles = { cache: new Collection() };
    assert.match(line(), /Dernier vocal non créé/);

    const weak = new PermissionsBitField(P.ViewChannel);
    const permissionsFor = f.lobby.permissionsFor;
    f.lobby.permissionsFor = () => weak;
    voice.resetCooldowns();
    await openRoom(f);
    assert.match(voice.lastProblem(f.guild).reason, /permissions/);

    f.lobby.permissionsFor = permissionsFor;
    f.guild.channels.create = create;
    voice.resetCooldowns();
    assert.ok(await openRoom(f));
    assert.equal(voice.lastProblem(f.guild), null);
    assert.doesNotMatch(line(), /Dernier vocal/);
});

// Vraies règles de Discord : droits du serveur, puis @everyone, rôles et membre du salon.
function lobbyWithPermissions(f, entries) {
    const cache = new Collection(entries.map(([id, type, allow, deny]) => [id, { id, type, allow: new PermissionsBitField(allow), deny: new PermissionsBitField(deny) }]));
    f.lobby.permissionOverwrites = { cache };
}

test('un vocal créé reprend les permissions du salon de création, pas celles de la catégorie', async () => {
    const f = fixture('840000000000000001');
    const base = new PermissionsBitField([P.ViewChannel, P.Connect, P.Speak, P.Stream]);
    f.lobby.permissionsFor = member => member.id === BOT_ID ? new PermissionsBitField(PermissionsBitField.All) : base;
    f.lobby.parent = {
        permissionsFor: () => new PermissionsBitField(PermissionsBitField.All),
        permissionOverwrites: { cache: new Collection([[MEMBER_ID, { id: MEMBER_ID, type: OverwriteType.Member, allow: new PermissionsBitField(P.Speak), deny: new PermissionsBitField(P.Stream) }]]) },
    };
    lobbyWithPermissions(f, [
        [f.guild.id, OverwriteType.Role, 0n, P.ViewChannel],
        [ROLE_ID, OverwriteType.Role, [P.ViewChannel, P.Connect, P.Speak, P.Stream, P.UseSoundboard], P.CreateInstantInvite],
    ]);
    const settings = voice.settingsFor(f.guild);
    settings.lobbyId = LOBBY_ID;
    voice.resetCooldowns();
    await voice.handleVoiceChange({ channelId: null }, f.place(f.user, LOBBY_ID), async () => {});

    const perms = new Map(f.created[0].permissionOverwrites.map(entry => [entry.id, entry]));
    assert.equal(perms.get(f.guild.id).deny, P.ViewChannel);
    assert.equal(perms.get(ROLE_ID).allow, P.ViewChannel | P.Connect | P.Speak | P.Stream | P.UseSoundboard);
    assert.equal(perms.get(ROLE_ID).deny, P.CreateInstantInvite);
    assert.equal(perms.has(MEMBER_ID), false, 'la catégorie ne doit plus être copiée');

    // Fermer puis rouvrir : les permissions du salon de création reviennent.
    let sent;
    f.roomChannel.permissionOverwrites.set = async entries => { sent = new Map(entries.map(entry => [entry.id, entry])); };
    const room = settings.rooms[ROOM_ID];
    await voice.changeRoom(f.roomChannel, room, { mode: 'ferme' });
    assert.equal(sent.get(ROLE_ID).allow & P.Connect, 0n);
    await voice.changeRoom(f.roomChannel, room, { mode: 'ouvert' });
    assert.equal(sent.get(ROLE_ID).allow, perms.get(ROLE_ID).allow);

    // Salon de création supprimé : un vocal réservé ne devient pas public.
    f.roomChannel.permissionsFor = () => base;
    f.roomChannel.permissionOverwrites.cache = f.lobby.permissionOverwrites.cache;
    f.guild.channels.cache.delete(LOBBY_ID);
    await voice.changeRoom(f.roomChannel, room, {});
    assert.equal(sent.get(f.guild.id).deny, P.ViewChannel);
});

test('Kernel sans Administrateur : il copie seulement ce qu\'il a le droit d\'accorder et garde l\'accès au panneau', () => {
    const f = fixture('840000000000000002');
    f.guild.members.me.permissions = new PermissionsBitField([P.ViewChannel, P.Connect, P.Speak, P.MoveMembers, P.ManageChannels, P.ManageRoles, P.SendMessages, P.ReadMessageHistory, P.EmbedLinks]);
    lobbyWithPermissions(f, [
        [f.guild.id, OverwriteType.Role, 0n, P.SendMessages],
        [ROLE_ID, OverwriteType.Role, [P.Speak, P.ManageRoles, P.PrioritySpeaker], 0n],
    ]);
    const result = new Map(voice.buildOverwrites(f.guild, f.lobby, { ownerId: USER_ID, mode: 'ouvert', allowed: [], blocked: [], disabled: [] }).map(entry => [entry.id, entry]));
    assert.equal(result.get(ROLE_ID).allow, P.Speak);
    assert.equal(result.get(f.guild.id).deny, P.SendMessages);
    const own = result.get(BOT_ID).allow;
    assert.equal(own & (P.SendMessages | P.EmbedLinks | P.ManageChannels), P.SendMessages | P.EmbedLinks | P.ManageChannels);
    assert.equal(own & P.ManageRoles, 0n);
});
