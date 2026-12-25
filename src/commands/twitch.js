'use strict';

const { EmbedBuilder } = require('discord.js');
const { jobs } = require('../config');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted, denyUnlessPro } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { hasCredentials } = require('../services/twitch');
const { describePing } = require('../services/liveAlerts');
const { buildTwitchDashboard } = require('../interactions/twitchDashboard');

const TWITCH_COLOR = '#6441a5';

module.exports = {
    name: 'twitch',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        if (await denyUnlessPro(interaction, config)) return;

        const sub = interaction.options.getSubcommand();

        if (sub === 'dashboard') {
            return interaction.reply({ ...buildTwitchDashboard(interaction.guild, config), flags: EPHEMERAL });
        }

        if (sub === 'configurer') {
            const channel = interaction.options.getChannel('salon');
            const username = interaction.options.getString('streamer').trim().toLowerCase().replace(/^@/, '');
            if (!/^\w{1,25}$/.test(username)) return replyEphemeral(interaction, 'Pseudo Twitch invalide (lettres, chiffres et _ uniquement, 25 caractères max).');

            config.twitchAlertChannelId = channel.id;
            config.twitchUsername = username;
            config.twitchAlertPing = interaction.options.getString('ping') || 'none';
            config.twitchLive = false; // force une nouvelle alerte même si un live est en cours
            saveGuildConfig(interaction.guild.id);

            return interaction.reply({
                embeds: [new EmbedBuilder()
                    .setTitle('Alertes Twitch configurées')
                    .setDescription(`Le bot surveillera **${username}** et enverra une alerte dans ${channel} dès qu'un live démarre.`)
                    .addFields(
                        { name: 'Ping', value: describePing(config.twitchAlertPing), inline: true },
                        { name: 'Vérification', value: `Toutes les ${jobs.twitch / 60000} minutes`, inline: true },
                    )
                    .setFooter({ text: 'Astuce : k!twitch dashboard ouvre un tableau de bord interactif pour tout reconfigurer.' })
                    .setColor(TWITCH_COLOR)
                    .setTimestamp()],
                flags: EPHEMERAL,
            });
        }

        if (sub === 'statut') {
            if (!config.twitchAlertChannelId) return replyEphemeral(interaction, 'Aucune alerte Twitch configurée. Utilise `k!twitch dashboard` ou `k!twitch configurer`.');
            const channel = interaction.guild.channels.cache.get(config.twitchAlertChannelId);
            return interaction.reply({
                embeds: [new EmbedBuilder()
                    .setTitle('Statut des alertes Twitch')
                    .addFields(
                        { name: 'Streamer surveillé', value: config.twitchUsername ? `**${config.twitchUsername}**` : 'Non défini', inline: true },
                        { name: 'Salon d\'alerte', value: channel ? `${channel}` : 'Salon introuvable', inline: true },
                        { name: 'Ping', value: describePing(config.twitchAlertPing), inline: true },
                        { name: 'État actuel', value: config.twitchLive ? 'En live en ce moment' : 'Hors ligne', inline: true },
                        { name: 'Identifiants API (.env)', value: hasCredentials() ? 'OK' : 'TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET manquants', inline: true },
                    )
                    .setColor(TWITCH_COLOR)
                    .setTimestamp()],
                flags: EPHEMERAL,
            });
        }

        config.twitchAlertChannelId = null;
        config.twitchLive = false;
        saveGuildConfig(interaction.guild.id);
        return replyEphemeral(interaction, 'Alertes Twitch désactivées.');
    },
};
