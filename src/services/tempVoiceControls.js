'use strict';

const { PermissionFlagsBits: P, RESTJSONErrorCodes } = require('discord.js');
const { isUserBlacklisted } = require('./blacklist');
const voice = require('./tempVoice');
const { unsafeText } = require('./contentFilter');
const { getGuildConfig } = require('../storage/guildConfig');

const snowflake = /^\d{17,20}$/;
const lists = { allowed: 'Liste blanche', blocked: 'Liste noire' };
const refused = message => ({ ok: false, message });
const applied = message => ({ ok: true, message });

async function setListed(channel, room, { list, memberId, enabled }) {
    if (!Object.hasOwn(lists, list) || typeof memberId !== 'string' || !snowflake.test(memberId)
        || (enabled !== undefined && typeof enabled !== 'boolean')) return refused('Liste ou membre invalide.');
    const wasListed = room[list].includes(memberId);
    const add = enabled ?? !wasListed;
    if (add === wasListed) return applied('Liste déjà à jour.');
    if (memberId === room.ownerId || memberId === channel.guild.members.me.id) return refused('Ce membre garde l’accès au vocal.');
    if (add && room[list].length >= voice.listLimit) return refused('Cette liste est pleine (' + voice.listLimit + ' membres max.).');

    if (add) {
        const member = await channel.guild.members.fetch({ user: memberId, force: true }).catch(error => {
            if (error.code === RESTJSONErrorCodes.UnknownMember) return null;
            throw error;
        });
        if (!member) return refused('Membre introuvable sur ce serveur.');
        if (list === 'allowed' && !voice.canJoinCategory(channel.parent, member)) {
            return refused('Ce membre doit déjà avoir accès aux vocaux de cette catégorie.');
        }
        if (list === 'blocked' && member.permissions.has(P.Administrator)) {
            return refused('Les administrateurs gardent l’accès aux salons.');
        }
    }
    const other = list === 'allowed' ? 'blocked' : 'allowed';
    await voice.changeRoom(channel, room, {
        [list]: add ? [...room[list], memberId] : room[list].filter(id => id !== memberId),
        [other]: add ? room[other].filter(id => id !== memberId) : room[other],
    });
    return applied(lists[list] + ' · Membre ' + (add ? 'ajouté.' : 'retiré.'));
}

async function setMedia(channel, room, { key, enabled }) {
    if (typeof key !== 'string' || !Object.hasOwn(voice.media, key)
        || (enabled !== undefined && typeof enabled !== 'boolean')) return refused('Option introuvable.');
    const restricted = room.disabled.includes(key);
    const restrict = enabled ?? !restricted;
    if (restrict === restricted) return applied('Restriction déjà à jour.');
    if (restrict && !channel.guild.members.me.permissions.has(voice.media[key].bits)) {
        return refused('Donne à Kernel la permission Discord correspondante sur le serveur.');
    }
    const disabled = restrict ? [...room.disabled, key] : room.disabled.filter(item => item !== key);
    await voice.changeRoom(channel, room, { disabled });
    if (key === 'pushToTalk') return applied(restrict ? 'Push-to-talk imposé.' : 'Push-to-talk facultatif.');
    return applied(voice.media[key].label + (restrict ? ' · Restriction activée.' : ' · Restriction levée.'));
}

function canDisconnect(channel, room, member) {
    return Boolean(member && member.voice?.channelId === channel.id && member.id !== room.ownerId
        && member.id !== channel.guild.members.me.id && !room.allowed.includes(member.id)
        && !member.permissions.has(P.Administrator));
}

async function purge(channel, room) {
    const targets = [...channel.members.values()].filter(member => canDisconnect(channel, room, member));
    const results = await Promise.allSettled(targets.map(async member => {
        if (member.voice.channelId !== channel.id) return false;
        await member.voice.disconnect('Déconnexion demandée par le propriétaire du vocal temporaire');
        return true;
    }));
    const count = results.filter(result => result.status === 'fulfilled' && result.value).length;
    const errors = results.filter(result => result.status === 'rejected').length;
    const message = count + ' membre(s) déconnecté(s).' + (errors ? ' Échecs Discord · ' + errors + '.' : '');
    return { ok: !errors || Boolean(count), message };
}

// Résumé lisible d'un emplacement : « Nom · 4 places · Fermé ».
function describeSlot(slot) {
    if (!slot) return 'Vide';
    const mode = voice.modes[slot.mode] || voice.modes.ouvert;
    return String(slot.name).slice(0, 40) + ' · ' + (slot.limit ? slot.limit + ' places' : 'illimité') + ' · ' + mode;
}

// Les 3 emplacements d'un membre : [{ slot, summary, empty, active }].
function describeSaves(guild, userId) {
    const profile = voice.profileOf(guild, userId);
    return Array.from({ length: voice.SLOTS }, (_, index) => ({
        slot: index + 1, empty: !profile?.slots[index], summary: describeSlot(profile?.slots[index]), active: Boolean(profile) && profile.active === index && Boolean(profile.slots[index]),
    }));
}

async function applyVoiceControl(channel, room, op, data = {}) {
    switch (op) {
        case 'mode': {
            if (typeof data.mode !== 'string' || !Object.hasOwn(voice.modes, data.mode)) return refused('Mode inconnu.');
            if (data.mode !== room.mode) await voice.changeRoom(channel, room, { mode: data.mode });
            return applied('Accès · ' + voice.modes[data.mode] + '.');
        }
        case 'settings': {
            const name = typeof data.name === 'string' ? data.name.trim() : '';
            const limit = data.limit;
            if (!name || name.length > 100 || !Number.isInteger(limit) || limit < 0 || limit > 99) {
                return refused('Saisis un nom de 1 à 100 caractères et un nombre de places entre 0 et 99.');
            }
            const unsafe = unsafeText(getGuildConfig(channel.guild.id), name);
            if (unsafe) return refused('Nom refusé : ' + unsafe + '.');
            const { renamePending } = await voice.editRoom(channel, { name, limit });
            return applied(renamePending ? 'Places mises à jour.' + voice.RENAME_PENDING : 'Nom et places mis à jour.');
        }
        case 'status': {
            if (typeof data.status !== 'string' || data.status.length > 500) return refused('Statut invalide (500 caractères max.).');
            if (!channel.permissionsFor(channel.guild.members.me)?.has(P.SetVoiceChannelStatus)) {
                return refused('Active la permission Statut du salon vocal pour Kernel.');
            }
            const status = data.status.trim();
            const unsafeStatus = unsafeText(getGuildConfig(channel.guild.id), status);
            if (unsafeStatus) return refused('Statut refusé : ' + unsafeStatus + '.');
            await voice.setStatus(channel, room, status);
            return applied(status ? 'Statut mis à jour.' : 'Statut effacé.');
        }
        case 'list':
            return setListed(channel, room, data);
        case 'media':
            return setMedia(channel, room, data);
        case 'transfer': {
            const member = typeof data.memberId === 'string' ? channel.members.get(data.memberId) : null;
            if (!member || member.user.bot || isUserBlacklisted(member.id) || member.id === room.ownerId
                || !voice.canJoinCategory(channel.parent, member)) {
                return refused('Choisis un autre membre humain actuellement dans ce vocal.');
            }
            await voice.transfer(channel, room, member);
            return applied('Propriété transférée.');
        }
        case 'purge':
            return data.confirmed === true ? purge(channel, room) : refused('Confirme la déconnexion des membres.');
        case 'disconnect': {
            const member = data.confirmed === true && typeof data.memberId === 'string' ? channel.members.get(data.memberId) : null;
            if (!canDisconnect(channel, room, member)) {
                return refused('Ce membre a quitté le vocal ou fait partie des membres protégés.');
            }
            await member.voice.disconnect('Déconnexion demandée par le propriétaire du vocal temporaire');
            return applied('Membre déconnecté du vocal.');
        }
        case 'save': {
            const profile = voice.profileOf(channel.guild, room.ownerId);
            const slot = data.slot === undefined ? (profile ? profile.active + 1 : 1) : data.slot;
            if (!Number.isInteger(slot) || slot < 1 || slot > voice.SLOTS) return refused('Emplacement de sauvegarde inconnu (1 à ' + voice.SLOTS + ').');
            voice.saveProfile(channel.guild, channel, room, slot - 1);
            return applied('Sauvegarde ' + slot + ' enregistrée : nom, places, accès et permissions. Elle sera utilisée pour tes prochains vocaux.');
        }
        case 'load': {
            const slot = data.slot;
            if (!Number.isInteger(slot) || slot < 1 || slot > voice.SLOTS) return refused('Emplacement de sauvegarde inconnu (1 à ' + voice.SLOTS + ').');
            const profile = voice.profileOf(channel.guild, room.ownerId);
            const saved = profile?.slots[slot - 1];
            if (!saved) return refused('La sauvegarde ' + slot + ' est vide.');
            const unsafe = unsafeText(getGuildConfig(channel.guild.id), saved.name);
            if (unsafe) return refused('Le nom de cette sauvegarde est refusé : ' + unsafe + '.');
            const me = channel.guild.members.me;
            const disabled = (saved.disabled || []).filter(key => Object.hasOwn(voice.media, key) && me.permissions.has(voice.media[key].bits));
            const mode = Object.hasOwn(voice.modes, saved.mode) ? saved.mode : 'ouvert';
            await voice.changeRoom(channel, room, { mode, disabled });
            const { renamePending } = await voice.editRoom(channel, { name: saved.name, limit: saved.limit });
            profile.active = slot - 1;
            voice.saveProfile(channel.guild, channel, room, slot - 1, saved.name); // garde l'emplacement actif à jour (même contenu)
            return applied('Sauvegarde ' + slot + ' chargée : ' + describeSlot(saved) + '.' + (renamePending ? voice.RENAME_PENDING : ''));
        }
        case 'reset': {
            if (data.confirmed !== true) return refused('Confirmation requise.');
            const result = await voice.resetRoom(channel, room);
            return applied('Vocal réinitialisé : ' + result.name + ', ' + (result.limit ? result.limit + ' places' : 'places illimitées') + ', accès ouvert, listes et restrictions vidées.'
                + (result.statusCleared ? '' : ' Le statut n’a pas pu être effacé (permission « Définir le statut du salon vocal »).')
                + (result.renamePending ? voice.RENAME_PENDING : ''));
        }
        case 'clearSaves': {
            if (data.confirmed !== true) return refused('Confirmation requise.');
            const count = voice.clearProfile(channel.guild, room.ownerId);
            return applied(count ? count + ' sauvegarde(s) supprimée(s). Tes prochains vocaux auront les réglages par défaut.' : 'Tu n’avais aucune sauvegarde.');
        }
        default:
            return refused('Action inconnue.');
    }
}

module.exports = { applyVoiceControl, canDisconnect, describeSlot, describeSaves, lists, snowflake };
