'use strict';

const { PermissionFlagsBits } = require('discord.js');
const { PREFIX } = require('../../config');
const { getGuildConfig } = require('../../storage/guildConfig');
const { publicSchema, currentValues } = require('../settingsSchema');
const { runDiagnostic } = require('../diagnostic');
const { dailySeries } = require('../dailyStats');
const { ChannelType, Collection } = require('discord.js');

// Réglages que le tableau de bord a le droit de modifier (liste fermée, vérifiée des deux côtés).
const CHANNEL_FIELDS = ['logChannelId', 'startupChannelId', 'suggestionChannelId', 'birthdayChannelId', 'bugReportChannelId', 'confessionChannelId'];
const BOOLEAN_FIELDS = ['antiSpam', 'levelsEnabled', 'levelMessages'];
const MANAGE = PermissionFlagsBits.ManageGuild | PermissionFlagsBits.Administrator;

// Un contrôle de permissions qui échoue ne doit jamais empêcher l'envoi de l'état au site.
function safeDiagnostic(guild) {
    try { return runDiagnostic(guild); } catch { return []; }
}

const nameOf = (guild, id) => guild.members.cache.get(id)?.displayName || id;
const isTextChannel = (channel) => Boolean(channel?.isTextBased?.() && !channel.isThread?.() && !channel.isVoiceBased?.());

// Qui peut gérer ce serveur : son propriétaire et les membres avec "Gérer le serveur" ou Administrateur.
// Le propriétaire du bot n'y figure pas (aucun passe-droit sur les serveurs des autres).
function managerIds(guild) {
    const ids = new Set();
    if (guild.ownerId) ids.add(guild.ownerId);
    for (const member of guild.members.cache.values()) {
        if (!member.user?.bot && member.permissions.has(MANAGE)) ids.add(member.id);
    }
    return [...ids];
}

// extraManagers : personnes dont le bot a vérifié en direct qu'elles gèrent ce serveur (k!dashboard), même si Discord n'a pas
// encore envoyé tous les membres au bot.
function buildGuildSnapshot(guild, extraManagers = []) {
    const config = getGuildConfig(guild.id);
    const top = Object.entries(config.messageCount).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, count]) => ({ name: nameOf(guild, id), count }));
    const kinds = {};
    for (const log of config.modLogs) kinds[log.type] = (kinds[log.type] || 0) + 1;
    return {
        id: guild.id,
        name: guild.name,
        icon: guild.iconURL({ size: 64, extension: 'png' }),
        members: guild.memberCount,
        managers: [...new Set([...managerIds(guild), ...extraManagers])],
        data: {
            id: guild.id, name: guild.name, members: guild.memberCount, isPro: Boolean(config.isPro), prefix: config.prefix || PREFIX,
            channels: guild.channels.cache.filter(isTextChannel).map((channel) => ({ id: channel.id, name: channel.name })).slice(0, 500),
            stats: {
                cases: config.casesCount, warned: Object.keys(config.warnings).length, bannedWords: config.bannedWords.length,
                giveaways: config.giveaways.length, polls: config.polls.length, reminders: config.reminders.length,
                messages: Object.values(config.messageCount).reduce((a, b) => a + b, 0),
            },
            top,
            daily: dailySeries(config),
            kinds,
            logs: config.modLogs.slice(0, 25).map((log) => ({ case: log.case || null, type: log.type, user: nameOf(guild, log.userId), moderator: nameOf(guild, log.moderatorId), reason: String(log.reason || '').slice(0, 200), at: log.timestamp })),
            settings: Object.fromEntries([...CHANNEL_FIELDS, ...BOOLEAN_FIELDS].map((field) => [field, config[field]])),
            // Réglages des fonctions (tickets, vérification, starboard...) : le site dessine les champs d'après ce schéma.
            schema: publicSchema(),
            config: currentValues(config),
            roles: (guild.roles?.cache || new Collection()).filter((role) => role.id !== guild.id && !role.managed).sort((a, b) => b.position - a.position).map((role) => ({ id: role.id, name: role.name })).slice(0, 250),
            categories: guild.channels.cache.filter((channel) => channel.type === ChannelType.GuildCategory).map((channel) => ({ id: channel.id, name: channel.name })).slice(0, 100),
            voiceChannels: guild.channels.cache.filter((channel) => channel.type === ChannelType.GuildVoice).map((channel) => ({ id: channel.id, name: channel.name })).slice(0, 200),
            diag: safeDiagnostic(guild),
        },
    };
}

module.exports = { buildGuildSnapshot, managerIds, isTextChannel, CHANNEL_FIELDS, BOOLEAN_FIELDS, MANAGE };
