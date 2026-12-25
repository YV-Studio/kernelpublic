'use strict';

const { EmbedBuilder } = require('discord.js');
const client = require('../client');
const { BOT_NAME, BOT_VERSION, limits } = require('../config');
const { COLORS } = require('../utils/embeds');
const { formatUptime } = require('../utils/text');
const { EPHEMERAL } = require('../utils/replies');
const { getGuildConfig } = require('../storage/guildConfig');
const { hasCredentials } = require('../services/twitch');

module.exports = {
    name: 'status',
    async execute(interaction) {
        const { guild } = interaction;
        const memoryMb = (process.memoryUsage().heapUsed / 1024 / 1024).toFixed(1);
        const base = new EmbedBuilder()
            .setTitle(`Statut de ${BOT_NAME}`)
            .setDescription(`**En ligne** - Ping : \`${client.ws.ping} ms\` | Uptime : \`${formatUptime(process.uptime())}\` | RAM : \`${memoryMb} Mo\``)
            .setThumbnail(client.user.displayAvatarURL())
            .setColor(COLORS.primary)
            .setFooter({ text: `${BOT_NAME} v${BOT_VERSION} - Node.js ${process.version}` })
            .setTimestamp();

        // En message privé : pas de serveur, donc seulement l'état du bot.
        if (!guild) return interaction.reply({ embeds: [base.addFields({ name: 'Serveurs', value: `Présent sur ${client.guilds.cache.size} serveur(s)` })] });

        const config = getGuildConfig(guild.id);
        const channelExists = (id) => Boolean(id && guild.channels.cache.get(id));
        const line = (ok, text) => `${ok ? '[OK]' : '[--]'} ${text}`;

        const twitchOk = channelExists(config.twitchAlertChannelId) && hasCredentials();
        const features = [
            line(config.autoRoleIds.length > 0, `Auto-rôles : ${config.autoRoleIds.length}/${limits.autoRoles} configurés`),
            line(channelExists(config.voiceCounterChannelId), 'Compteur vocal'),
            line(channelExists(config.goalChannelId), 'Compteur objectif'),
            line(channelExists(config.suggestionChannelId), 'Salon de suggestions'),
            line(channelExists(config.birthdayChannelId), 'Annonces d\'anniversaires'),
            line(channelExists(config.logChannelId), 'Logs de modération'),
            line(channelExists(config.dashboardChannelId), 'Tableau de bord'),
            line(config.bannedWords.length > 0, `Auto-modération : ${config.bannedWords.length} mot(s) interdit(s)`),
            line(config.antiSpam, 'Anti-spam'),
            line(twitchOk, `Alertes Twitch${twitchOk ? ` (${config.twitchLive ? 'en live actuellement' : 'hors ligne'})` : ' : non configuré'}`),
        ];

        return interaction.reply({ embeds: [base.addFields({ name: 'Fonctionnalités', value: features.join('\n') })], flags: EPHEMERAL });
    },
};
