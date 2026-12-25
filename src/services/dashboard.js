'use strict';

const { EmbedBuilder } = require('discord.js');
const client = require('../client');
const { COLORS } = require('../utils/embeds');
const { getMemberBreakdown } = require('../utils/memberStats');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const logger = require('../utils/logger');
const { limits } = require('../config');

function liveState(isLive) {
    return isLive ? 'En live' : 'Hors ligne';
}

async function buildDashboardEmbed(guild, config) {
    const { humans, bots } = await getMemberBreakdown(guild);
    const inVoice = guild.voiceStates.cache.filter((state) => state.channelId && state.member && !state.member.user.bot).size;
    const totalMessages = Object.values(config.messageCount).reduce((sum, n) => sum + n, 0);
    const topUser = Object.entries(config.messageCount).sort((a, b) => b[1] - a[1])[0];
    const activeWarnings = Object.values(config.warnings).reduce((sum, list) => sum + list.length, 0);

    return new EmbedBuilder()
        .setTitle(`Tableau de bord - ${guild.name}`)
        .setThumbnail(guild.iconURL())
        .addFields(
            { name: 'Membres', value: `${humans} humains, ${bots} bots`, inline: true },
            { name: 'En vocal', value: `${inVoice}`, inline: true },
            { name: 'Messages totaux', value: `${totalMessages}`, inline: true },
            { name: 'Membre le plus actif', value: topUser ? `<@${topUser[0]}> (${topUser[1]} messages)` : 'Aucune donnée', inline: true },
            { name: 'Avertissements actifs', value: `${activeWarnings}`, inline: true },
            { name: 'Auto-rôles', value: `${config.autoRoleIds.length}/${limits.autoRoles}`, inline: true },
            { name: 'Twitch', value: liveState(config.twitchLive), inline: true },
            { name: 'YouTube', value: liveState(config.youtubeLive), inline: true },
        )
        .setColor(COLORS.primary)
        .setFooter({ text: 'Dernière mise à jour' })
        .setTimestamp();
}

async function updateGuildDashboard(guild) {
    const config = getGuildConfig(guild.id);
    const channel = config.dashboardChannelId && guild.channels.cache.get(config.dashboardChannelId);
    if (!channel?.isTextBased()) return false;

    const embed = await buildDashboardEmbed(guild, config);
    if (config.dashboardMessageId) {
        const existing = await channel.messages.fetch(config.dashboardMessageId).catch(() => null);
        if (existing) {
            await existing.edit({ embeds: [embed] });
            return true;
        }
    }
    const message = await channel.send({ embeds: [embed] });
    config.dashboardMessageId = message.id;
    saveGuildConfig(guild.id);
    return true;
}

async function updateAllDashboards() {
    for (const guild of client.guilds.cache.values()) {
        await updateGuildDashboard(guild).catch((error) => logger.error('dashboard', `Mise à jour impossible (${guild.name})`, error));
    }
}

module.exports = { updateGuildDashboard, updateAllDashboards };
