'use strict';

const {
    ChannelType, OverwriteType, PermissionFlagsBits: P, RESTJSONErrorCodes, Routes,
} = require('discord.js');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { isUserBlacklisted } = require('./blacklist');
const { unsafeText } = require('./contentFilter');
const { tempVoice: limits } = require('../config');
const logger = require('../utils/logger');

const media = {
    micro: { label: 'Micro', bits: P.Speak },
    pushToTalk: { label: 'Push-to-talk', bits: P.UseVAD, active: 'Maintiens une touche pour parler' },
    video: { label: 'Vidéo et partage d’écran', bits: P.Stream },
    sons: { label: 'Soundboard', bits: P.UseSoundboard | P.UseExternalSounds },
    chat: { label: 'Messages dans le chat', bits: P.SendMessages, active: 'Envoi de messages verrouillé' },
    invitations: { label: 'Création d’invitations', bits: P.CreateInstantInvite },
    activites: { label: 'Activités Discord', bits: P.UseEmbeddedActivities },
};
const modes = { ouvert: 'Ouvert', ferme: 'Fermé', prive: 'Privé' };
const required = [
    P.ViewChannel, P.Connect, P.MoveMembers, P.ManageChannels, P.ManageRoles,
    P.SendMessages, P.ReadMessageHistory, P.EmbedLinks,
];
const access = P.ViewChannel | P.Connect;
const listLimit = 20;
const pending = new Map();
const lastCreate = new Map(); // "serveur:membre" -> horodatage de la dernière création

function serialize(guildId, action) {
    const previous = pending.get(guildId) || Promise.resolve();
    const next = previous.catch(() => {}).then(action);
    pending.set(guildId, next);
    return next.finally(() => {
        if (pending.get(guildId) === next) pending.delete(guildId);
    });
}

function settingsFor(guild) {
    return getGuildConfig(guild.id).tempVoice;
}

// Salon de création : le principal (réglé avec k!vocal config) ou, sur un serveur Pro, un des salons supplémentaires.
// Retourne { id, categoryId, template, limit, roleId } ou null si ce salon ne crée pas de vocaux.
function lobbyInfo(guild, id) {
    if (!id) return null;
    const settings = settingsFor(guild);
    const pro = Boolean(getGuildConfig(guild.id).isPro);
    if (id === settings.lobbyId) {
        return {
            id, categoryId: settings.categoryId,
            template: pro ? settings.template : null, limit: pro ? settings.defaultLimit : 0, roleId: pro ? settings.creatorRoleId : null,
        };
    }
    const extra = pro ? settings.lobbies?.[id] : null;
    return extra ? { id, categoryId: extra.categoryId || null, template: extra.template || null, limit: extra.limit || 0, roleId: extra.roleId || null } : null;
}

// Nom du vocal : profil sauvegardé, sinon modèle du salon de création, sinon nom par défaut.
// Un nom qui ne passe plus les règles du serveur (mot interdit ajouté depuis, lien) est remplacé par le nom par défaut.
function roomName(config, member, info, profile) {
    const fallback = ('Vocal de ' + member.displayName).slice(0, 100);
    const wanted = profile?.name || (info.template ? info.template.replace(/\{pseudo\}/g, member.displayName) : null);
    if (!wanted || unsafeText(config, wanted)) return fallback;
    return wanted.slice(0, 100);
}

// Applique un nouveau modèle de nom aux vocaux automatiques déjà ouverts : seuls ceux dont le nom est encore celui de l'ancien
// modèle (ou le nom par défaut) sont renommés ; un nom choisi par le propriétaire n'est jamais touché.
// Retourne la liste des salons qui n'ont pas pu être renommés.
async function updateRoomNames(guild, previousTemplate, lobbyId = settingsFor(guild).lobbyId) {
    return serialize(guild.id, async () => {
        const config = getGuildConfig(guild.id);
        const failures = [];
        for (const [id, room] of Object.entries(config.tempVoice.rooms)) {
            if (room.lobbyId !== lobbyId) continue;
            const channel = guild.channels.cache.get(id);
            if (channel?.type !== ChannelType.GuildVoice) continue;
            try {
                const owner = guild.members.cache.get(room.ownerId) || await guild.members.fetch(room.ownerId).catch(() => null);
                if (!owner) continue; // propriétaire parti du serveur : rien à renommer
                const previous = roomName(config, owner, { template: previousTemplate }, null);
                const fallback = roomName(config, owner, { template: null }, null);
                if (channel.name !== previous && channel.name !== fallback) continue;
                const name = roomName(config, owner, lobbyInfo(guild, room.lobbyId), null);
                if (name !== channel.name) await channel.setName(name, 'Modèle de nom modifié');
            } catch (error) {
                failures.push(id);
                logger.warn('vocal', 'Application du modèle impossible pour le salon ' + id, error);
            }
        }
        return failures;
    });
}

// Comme updateRoomNames, mais sans bloquer plus de `waitMs` : Discord limite le renommage d'un salon (2 fois par 10 minutes), les
// renommages peuvent donc durer. Au-delà, ils continuent en arrière-plan et on le dit. Retourne { pending, failures }.
async function renameOpenRooms(guild, previousTemplate, lobbyId, { waitMs = 4000 } = {}) {
    const job = updateRoomNames(guild, previousTemplate, lobbyId).catch((error) => {
        logger.warn('vocal', 'Renommage des vocaux ouverts impossible', error);
        return ['?'];
    });
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), waitMs); });
    const result = await Promise.race([job, late]);
    clearTimeout(timer);
    return result === null ? { pending: true, failures: [] } : { pending: false, failures: result };
}

const TEMPLATE_RENAME_FAILED = 'Modèle enregistré, mais certains vocaux existants n’ont pas pu être renommés. Vérifie la permission « Gérer les salons ». Les prochains vocaux utiliseront le modèle.';
const TEMPLATE_RENAME_PENDING = 'Modèle enregistré. Les vocaux déjà ouverts sont renommés en arrière-plan (Discord limite le renommage).';

function canConfigure(lobby, category) {
    const bot = lobby.guild.members.me;
    return Boolean(bot?.permissions.has([P.ManageChannels, P.ViewChannel, P.Connect])
        && lobby.permissionsFor(bot)?.has([P.ViewChannel, P.Connect, P.MoveMembers])
        && basePermissions(category, bot)?.has(required));
}

function basePermissions(category, member) {
    return category ? category.permissionsFor(member) : member.permissions;
}

function canJoinCategory(category, member) {
    return basePermissions(category, member)?.has(access) === true;
}

function buildOverwrites(guild, category, room) {
    let restricted = 0n;
    if (room.mode !== 'ouvert') restricted |= P.Connect;
    if (room.mode === 'prive') restricted |= P.ViewChannel;
    for (const key of room.disabled) restricted |= media[key]?.bits ?? 0n;

    // Les autorisations explicites des rôles/membres priment sur le refus de @everyone.
    const overwrites = new Map();
    for (const entry of category?.permissionOverwrites.cache.values() || []) {
        overwrites.set(entry.id, {
            id: entry.id, type: entry.type,
            allow: entry.allow.bitfield & ~restricted, deny: entry.deny.bitfield,
        });
    }

    function set(id, type, allow, deny = 0n) {
        const old = overwrites.get(id) || { allow: 0n, deny: 0n };
        overwrites.set(id, {
            id, type, allow: (old.allow | allow) & ~deny, deny: (old.deny | deny) & ~allow,
        });
    }

    set(guild.id, OverwriteType.Role, 0n, restricted);
    for (const id of room.blocked) set(id, OverwriteType.Member, 0n, P.Connect);
    for (const id of [room.ownerId, ...room.allowed]) {
        const member = guild.members.cache.get(id);
        if (!member || !canJoinCategory(category, member)) continue;
        const base = basePermissions(category, member);
        set(id, OverwriteType.Member, access | (base.bitfield & restricted));
    }
    // Kernel doit pouvoir publier ou réparer le panneau même si le chat est verrouillé.
    set(guild.members.me.id, OverwriteType.Member, access | (restricted & P.SendMessages));
    return [...overwrites.values()];
}

function getRoom(guild, id) {
    const room = settingsFor(guild).rooms[id];
    const channel = guild.channels.cache.get(id);
    return room && channel?.type === ChannelType.GuildVoice ? { channel, room } : null;
}

function controlledRoom(guild, userId, channelId) {
    if (guild.voiceStates.cache.get(userId)?.channelId !== channelId) return null;
    const current = getRoom(guild, channelId);
    return current?.room.ownerId === userId ? current : null;
}

async function changeRoom(channel, room, updates) {
    const next = { ...room, ...updates };
    await Promise.all([next.ownerId, ...next.allowed].map(async id => {
        if (channel.guild.members.cache.has(id)) return;
        try {
            await channel.guild.members.fetch(id);
        } catch (error) {
            if (error.code !== RESTJSONErrorCodes.UnknownMember) throw error;
        }
    }));
    await channel.permissionOverwrites.set(buildOverwrites(channel.guild, channel.parent, next));
    Object.assign(room, updates);
    saveGuildConfig(channel.guild.id);
}

async function transfer(channel, room, member) {
    await changeRoom(channel, room, {
        ownerId: member.id,
        allowed: room.allowed.filter(id => id !== member.id),
        blocked: room.blocked.filter(id => id !== member.id),
    });
}

// ----- Sauvegardes : 3 emplacements par membre -----
const SLOTS = 3;

// Profil d'un membre : { active, slots: [réglage|null, ...] }. L'ancien format (un seul réglage) devient l'emplacement 1.
function profileOf(guild, userId, { create = false } = {}) {
    const profiles = settingsFor(guild).profiles;
    let profile = profiles[userId];
    if (profile && !Array.isArray(profile.slots)) {
        profile = { active: 0, slots: [{ ...profile }, null, null] };
        profiles[userId] = profile;
    }
    if (!profile && create) {
        profile = { active: 0, slots: Array(SLOTS).fill(null) };
        profiles[userId] = profile;
    }
    if (profile) {
        while (profile.slots.length < SLOTS) profile.slots.push(null);
        if (!(profile.active >= 0 && profile.active < SLOTS)) profile.active = 0;
    }
    return profile || null;
}

// Réglage appliqué aux nouveaux vocaux : l'emplacement actif (le dernier sauvegardé ou chargé), sinon le premier rempli.
function activeSlot(profile) {
    if (!profile) return null;
    return profile.slots[profile.active] || profile.slots.find(Boolean) || null;
}

function saveProfile(guild, channel, room, slot = null) {
    const profile = profileOf(guild, room.ownerId, { create: true });
    const index = slot === null ? profile.active : slot;
    profile.slots[index] = {
        name: channel.name, limit: channel.userLimit, mode: room.mode, disabled: [...room.disabled], savedAt: Date.now(),
    };
    profile.active = index;
    saveGuildConfig(guild.id);
    return index;
}

// Supprime toutes les sauvegardes du membre. Retourne le nombre d'emplacements qui étaient remplis.
function clearProfile(guild, userId) {
    const profile = profileOf(guild, userId);
    const count = profile ? profile.slots.filter(Boolean).length : 0;
    delete settingsFor(guild).profiles[userId];
    saveGuildConfig(guild.id);
    return count;
}

// Remet le vocal à zéro : nom et places par défaut (modèle du salon de création), accès ouvert, listes vidées, restrictions et statut retirés.
// Les membres présents restent. Les sauvegardes ne sont pas touchées.
async function resetRoom(channel, room) {
    const guild = channel.guild;
    const owner = guild.members.cache.get(room.ownerId) || await guild.members.fetch(room.ownerId).catch(() => null);
    const info = lobbyInfo(guild, room.lobbyId) || lobbyInfo(guild, settingsFor(guild).lobbyId) || { template: null, limit: 0 };
    const name = owner ? roomName(getGuildConfig(guild.id), owner, info, null) : channel.name;
    const limit = info.limit || 0;

    await changeRoom(channel, room, { mode: 'ouvert', allowed: [], blocked: [], disabled: [] });
    if (channel.name !== name || channel.userLimit !== limit) await channel.edit({ name, userLimit: limit });
    let statusCleared = true;
    if (room.status) {
        statusCleared = await setStatus(channel, room, '').then(() => true, () => false);
    }
    return { name, limit, statusCleared };
}

async function setStatus(channel, room, status) {
    await channel.client.rest.put(Routes.channelVoiceStatus(channel.id), {
        body: { status: status || null },
    });
    room.status = status;
    saveGuildConfig(channel.guild.id);
}

function forgetRoom(guild, id) {
    delete settingsFor(guild).rooms[id];
    saveGuildConfig(guild.id);
}

async function removeIfEmpty(channel) {
    if (channel.members.size) return;
    try {
        await channel.delete('Salon vocal temporaire vide');
    } catch (error) {
        if (error.code !== RESTJSONErrorCodes.UnknownChannel) throw error;
    }
    forgetRoom(channel.guild, channel.id);
}

async function reconcile(guild, id, refreshPanel) {
    if (!guild.available) return;
    const current = getRoom(guild, id);
    if (!current) return forgetRoom(guild, id);
    const { channel, room } = current;
    if (!channel.members.size) return removeIfEmpty(channel);
    if (channel.members.has(room.ownerId)) return;

    const successor = channel.members.find(member => !member.user.bot && canJoinCategory(channel.parent, member)
        && !room.blocked.includes(member.id) && !isUserBlacklisted(member.id));
    if (!successor) return;
    await transfer(channel, room, successor);
    await refreshPanel(channel, room);
}

async function moveFromLobby(guild, member, lobbyId, channel) {
    if (guild.voiceStates.cache.get(member.id)?.channelId !== lobbyId) return false;
    await member.voice.setChannel(channel, 'Salon vocal temporaire');
    return true;
}

async function createRoom(guild, lobby, member, refreshPanel, info) {
    const settings = settingsFor(guild);
    const config = getGuildConfig(guild.id);
    const category = info.categoryId ? guild.channels.cache.get(info.categoryId) : lobby.parent;
    if (info.categoryId && category?.type !== ChannelType.GuildCategory) return;
    if (!canConfigure(lobby, category) || !canJoinCategory(category, member)) return;
    if (info.roleId && !member.roles.cache.has(info.roleId)) return; // Pro : seul le rôle choisi peut créer un vocal

    const existing = Object.keys(settings.rooms)
        .map(id => getRoom(guild, id))
        .find(current => current?.room.ownerId === member.id);
    if (existing) {
        await moveFromLobby(guild, member, lobby.id, existing.channel);
        return;
    }

    // Protection contre les créations en boucle (entrer et sortir du salon de création) et contre le remplissage du serveur.
    const cooldownKey = guild.id + ':' + member.id;
    if (Date.now() - (lastCreate.get(cooldownKey) || 0) < limits.createCooldownMs) return;
    if (Object.keys(settings.rooms).length >= limits.maxRooms) return;
    lastCreate.set(cooldownKey, Date.now());
    if (lastCreate.size > 500) for (const [k, at] of lastCreate) if (Date.now() - at > 60_000) lastCreate.delete(k);

    const profile = activeSlot(profileOf(guild, member.id));
    const room = {
        ownerId: member.id, lobbyId: lobby.id, mode: profile?.mode || 'ouvert',
        allowed: [], blocked: [], status: '', panelId: null,
        disabled: (profile?.disabled || []).filter(key => Object.hasOwn(media, key) && guild.members.me.permissions.has(media[key].bits)),
    };
    const channel = await guild.channels.create({
        name: roomName(config, member, info, profile),
        type: ChannelType.GuildVoice,
        parent: category?.id,
        nsfw: lobby.nsfw || undefined,
        userLimit: profile?.limit ?? info.limit ?? 0,
        permissionOverwrites: buildOverwrites(guild, category, room),
        reason: 'Création d’un salon vocal temporaire',
    });
    settings.rooms[channel.id] = room;
    saveGuildConfig(guild.id);

    let moved = false;
    try {
        moved = await moveFromLobby(guild, member, lobby.id, channel);
    } finally {
        if (!moved) await removeIfEmpty(channel);
    }
    if (moved) await refreshPanel(channel, room, { create: true });
}

async function handleVoiceChange(oldState, newState, refreshPanel) {
    const { guild, member } = newState;
    const from = oldState.channelId;
    const to = newState.channelId;
    if (from === to || !guild.available) return;
    const settings = settingsFor(guild);
    const enteredLobby = to && Boolean(lobbyInfo(guild, to)) && member
        && !member.user.bot && !isUserBlacklisted(member.id);
    if (!enteredLobby && !settings.rooms[from] && !settings.rooms[to]) return;

    await serialize(guild.id, async () => {
        if (settings.rooms[from]) await reconcile(guild, from, refreshPanel);
        if (settings.rooms[to]) await reconcile(guild, to, refreshPanel);
        const info = enteredLobby ? lobbyInfo(guild, to) : null;
        if (!info) return;
        const lobby = guild.channels.cache.get(to);
        if (lobby && guild.voiceStates.cache.get(member.id)?.channelId === to) {
            await createRoom(guild, lobby, member, refreshPanel, info);
        }
    });
}

async function reconcileAll(guilds, refreshPanel) {
    for (const guild of guilds) {
        if (!guild.available) continue;
        await serialize(guild.id, async () => {
            for (const id of Object.keys(settingsFor(guild).rooms)) {
                try {
                    await reconcile(guild, id, refreshPanel);
                    const current = getRoom(guild, id);
                    if (current?.room.panelId) await refreshPanel(current.channel, current.room, { upgradeOnly: true });
                } catch (error) {
                    logger.warn('vocal', 'Entretien impossible pour le salon ' + id, error);
                }
            }
        });
    }
}

// Pour les tests : oublie les délais de création.
const resetCooldowns = () => lastCreate.clear();

module.exports = {
    SLOTS, profileOf, activeSlot, clearProfile, resetRoom, resetCooldowns, lobbyInfo, media, modes, listLimit, serialize, settingsFor, canConfigure, canJoinCategory, buildOverwrites,
    controlledRoom, changeRoom, transfer, saveProfile, setStatus, handleVoiceChange, reconcileAll, updateRoomNames, renameOpenRooms, TEMPLATE_RENAME_FAILED, TEMPLATE_RENAME_PENDING,
};
