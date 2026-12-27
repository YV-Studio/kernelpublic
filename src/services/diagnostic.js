'use strict';

const { ChannelType, PermissionFlagsBits: P } = require('discord.js');
const { getGuildConfig } = require('../storage/guildConfig');
const { lastProblem } = require('./tempVoice');

const NAMES = new Map(Object.entries(P).map(([name, value]) => [value, name]));
const FR = {
    ViewChannel: 'Voir le salon', SendMessages: 'Envoyer des messages', EmbedLinks: 'Intégrer des liens', ReadMessageHistory: 'Lire l\'historique',
    ManageMessages: 'Gérer les messages', ManageChannels: 'Gérer les salons', ManageRoles: 'Gérer les rôles', MoveMembers: 'Déplacer des membres',
    ManageGuild: 'Gérer le serveur', Connect: 'Se connecter', KickMembers: 'Expulser des membres', BanMembers: 'Bannir des membres', ModerateMembers: 'Exclure temporairement des membres',
    SetVoiceChannelStatus: 'Définir le statut du salon vocal', AttachFiles: 'Joindre des fichiers', AddReactions: 'Ajouter des réactions',
};
const label = (bit) => FR[NAMES.get(bit)] || NAMES.get(bit) || String(bit);

// Permissions manquantes (sur un salon si fourni, sinon au niveau du serveur).
function missing(me, bits, channel = null) {
    const have = channel ? channel.permissionsFor(me) : me.permissions;
    return bits.filter((bit) => !have?.has(bit)).map(label);
}

function roleProblem(guild, me, roleId, name) {
    const role = roleId ? guild.roles.cache.get(roleId) : null;
    if (!role) return `${name} : rôle introuvable`;
    if (!role.editable) return `${name} : mon rôle doit être placé AU-DESSUS du rôle « ${role.name} »`;
    return null;
}

// Vérifie, fonction par fonction, que le bot a les permissions utiles. Retourne
// [{ feature, state: 'ok' | 'todo' | 'off', problems: [texte] }]. Ne modifie rien.
function runDiagnostic(guild) {
    const me = guild.members.me;
    const config = getGuildConfig(guild.id);
    const results = [];
    const add = (feature, enabled, check) => {
        if (!enabled) return results.push({ feature, state: 'off', problems: [] });
        const problems = check().filter(Boolean);
        return results.push({ feature, state: problems.length ? 'todo' : 'ok', problems });
    };
    const chanPerms = (id, bits, name) => {
        const channel = id ? guild.channels.cache.get(id) : null;
        if (!channel) return `${name} : salon introuvable`;
        const lacking = missing(me, bits, channel);
        return lacking.length ? `${name} (<#${id}>) : il manque ${lacking.join(', ')}` : null;
    };
    const send = [P.ViewChannel, P.SendMessages, P.EmbedLinks];

    add('Modération de base', true, () => {
        const lacking = missing(me, [P.ManageMessages, P.ModerateMembers, P.KickMembers, P.BanMembers]);
        return lacking.length ? [`Il manque (serveur) : ${lacking.join(', ')}`] : [];
    });
    add('Salon des logs', Boolean(config.logChannelId), () => [chanPerms(config.logChannelId, send, 'Logs')]);

    add('Auto-rôles', config.autoRoleIds.length > 0, () => [
        !me.permissions.has(P.ManageRoles) ? 'Il manque « Gérer les rôles »' : null,
        ...config.autoRoleIds.map((id) => roleProblem(guild, me, id, 'Auto-rôle')),
    ]);

    add('Suivi des invitations', config.invites.enabled, () => [
        !me.permissions.has(P.ManageGuild) ? 'Il manque « Gérer le serveur » (lecture des invitations)' : null,
        config.invites.channelId ? chanPerms(config.invites.channelId, [P.ViewChannel, P.SendMessages], 'Salon des arrivées') : null,
    ]);

    const tv = config.tempVoice;
    add('Vocaux temporaires', Boolean(tv.lobbyId), () => {
        const lobby = guild.channels.cache.get(tv.lobbyId);
        const category = tv.categoryId ? guild.channels.cache.get(tv.categoryId) : lobby?.parent;
        const out = [];
        if (!lobby) return ['Le salon de création est introuvable'];
        const lobbyLack = missing(me, [P.ViewChannel, P.Connect, P.MoveMembers], lobby);
        if (lobbyLack.length) out.push(`Salon de création : il manque ${lobbyLack.join(', ')}`);
        const need = [P.ViewChannel, P.Connect, P.MoveMembers, P.ManageChannels, P.ManageRoles, P.SendMessages, P.ReadMessageHistory, P.EmbedLinks];
        const have = category ? category.permissionsFor(me) : me.permissions;
        const lack = need.filter((bit) => !have?.has(bit)).map(label);
        if (lack.length) out.push(`Catégorie de destination : il manque ${lack.join(', ')}`);
        // Les vocaux reprennent les permissions du salon de création : Discord refuse celles que le bot n'a pas lui-même.
        const copied = [...(lobby.permissionOverwrites?.cache?.values() || [])].reduce((bits, entry) => bits | entry.allow.bitfield | entry.deny.bitfield, 0n);
        const lent = Object.values(P).filter((bit) => (copied & bit) && !me.permissions.has(bit)).map(label);
        if (lent.length) out.push(`Salon de création : il règle des permissions que je n'ai pas sur le serveur, donc je ne peux pas les copier (${lent.join(', ')})`);
        const failed = lastProblem(guild);
        if (failed) out.push(`Dernier vocal non créé (<t:${Math.floor(failed.at / 1000)}:R>) : ${failed.reason}`);
        if (!me.permissions.has(P.SetVoiceChannelStatus)) out.push('Statut du salon vocal : il manque « Définir le statut du salon vocal » (le bouton Statut ne marchera pas)');
        return out;
    });

    const t = config.tickets;
    add('Tickets (Pro)', Boolean(t.staffRoleId), () => [
        config.isPro ? null : 'Le serveur n\'est pas Pro : les tickets sont inactifs',
        ...missing(me, [P.ManageChannels, P.ManageRoles]).length ? [`Il manque (serveur) : ${missing(me, [P.ManageChannels, P.ManageRoles]).join(', ')}`] : [],
        t.categoryId ? chanPerms(t.categoryId, [P.ViewChannel, P.ManageChannels], 'Catégorie des tickets') : null,
        t.logChannelId ? chanPerms(t.logChannelId, [...send, P.AttachFiles], 'Journal des tickets') : null,
    ]);

    const v = config.verification;
    add('Vérification (Pro)', v.enabled, () => [
        config.isPro ? null : 'Le serveur n\'est pas Pro : la vérification est inactive',
        roleProblem(guild, me, v.roleId, 'Rôle de vérification'),
        v.kickAfterHours && !me.permissions.has(P.KickMembers) ? 'Expulsion automatique : il manque « Expulser des membres »' : null,
    ]);

    add('Niveaux et rôles de niveau (Pro)', config.levelsEnabled && Object.keys(config.levelRoles).length > 0, () =>
        Object.values(config.levelRoles).map((id) => roleProblem(guild, me, id, 'Récompense de niveau')));

    add('Starboard (Pro)', config.starboard.enabled, () => [
        config.isPro ? null : 'Le serveur n\'est pas Pro : le starboard est inactif',
        chanPerms(config.starboard.channelId, [...send, P.ReadMessageHistory], 'Salon du starboard'),
    ]);

    add('Journal avancé (Pro)', Boolean(config.journal.channelId), () => [
        config.isPro ? null : 'Le serveur n\'est pas Pro : le journal avancé est inactif',
        chanPerms(config.journal.channelId, send, 'Salon du journal'),
    ]);

    const abuse = config.abuse;
    add('Anti-abus (Pro)', abuse.mentions.enabled || abuse.caps.enabled || abuse.emojis.enabled || abuse.ghostPing, () => [
        config.isPro ? null : 'Le serveur n\'est pas Pro : l\'anti-abus est inactif',
        !me.permissions.has(P.ManageMessages) ? 'Il manque « Gérer les messages » (suppression des messages abusifs)' : null,
    ]);

    return results;
}

const isVoice = (channel) => channel?.type === ChannelType.GuildVoice;

module.exports = { runDiagnostic, missing, isVoice };
