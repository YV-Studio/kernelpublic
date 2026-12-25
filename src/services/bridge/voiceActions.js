'use strict';

const voice = require('../tempVoice');
const { applyVoiceControl, describeSaves, snowflake } = require('../tempVoiceControls');
const { refreshPanel } = require('../../interactions/tempVoice');
const { isUserBlacklisted } = require('../blacklist');

const OPERATIONS = new Set(['listRooms', 'mode', 'settings', 'status', 'list', 'media', 'transfer', 'purge', 'disconnect', 'save', 'load', 'reset', 'clearSaves']);
const validId = id => typeof id === 'string' && snowflake.test(id);
const refused = message => ({ ok: false, message });

function describe(guild, channel, room) {
    const memberOf = id => ({ id, name: guild.members.cache.get(id)?.displayName || id });
    return {
        guildId: guild.id, guildName: guild.name, roomId: channel.id, name: channel.name,
        limit: channel.userLimit, mode: room.mode, status: room.status, disabled: room.disabled,
        allowed: room.allowed.map(memberOf), blocked: room.blocked.map(memberOf),
        saves: describeSaves(guild, room.ownerId), // les 3 emplacements de sauvegarde du propriétaire
        present: [...channel.members.values()]
            .filter(member => member.id !== room.ownerId && !member.user.bot
                && !isUserBlacklisted(member.id) && voice.canJoinCategory(channel.parent, member))
            .map(member => ({ id: member.id, name: member.displayName || member.id })),
    };
}

function ownedRooms(client, userId) {
    const visible = [];
    for (const guild of client.guilds.cache.values()) {
        const channelId = guild.available && guild.voiceStates.cache.get(userId)?.channelId;
        if (!channelId) continue;
        const current = voice.controlledRoom(guild, userId, channelId);
        if (current) visible.push(describe(guild, current.channel, current.room));
    }
    return { rooms: visible };
}

async function applyVoiceAction(client, action) {
    if (!validId(action.userId) || isUserBlacklisted(action.userId)) return refused('Accès refusé aux vocaux.');
    const createdAt = action.createdAt;
    if (!Number.isInteger(createdAt) || Math.floor(Date.now() / 1000) - createdAt > 45) {
        return refused('Demande expirée. Actualise le panneau.');
    }
    const payload = action.value;
    if (!payload || !OPERATIONS.has(payload.op) || !payload.data
        || typeof payload.data !== 'object' || Array.isArray(payload.data)) return refused('Demande vocale invalide.');

    if (payload.op === 'listRooms') return { ok: true, data: ownedRooms(client, action.userId) };
    if (!validId(action.guildId) || !validId(payload.roomId)) return refused('Salon introuvable.');
    const guild = client.guilds.cache.get(action.guildId);
    if (!guild?.available) return refused('Ce serveur est indisponible.');

    return voice.serialize(guild.id, async () => {
        const current = voice.controlledRoom(guild, action.userId, payload.roomId);
        if (!current || !guild.available || isUserBlacklisted(action.userId)) {
            return refused('Connecte-toi à ton vocal. Seul son propriétaire peut le contrôler.');
        }
        if (Math.floor(Date.now() / 1000) - createdAt > 45) return refused('Demande expirée. Actualise le panneau.');
        const { channel, room } = current;
        const result = await applyVoiceControl(channel, room, payload.op, payload.data);
        if (result.ok) {
            await refreshPanel(channel, room);
            return { ...result, data: ownedRooms(client, action.userId) };
        }
        return result;
    });
}

module.exports = { applyVoiceAction };
