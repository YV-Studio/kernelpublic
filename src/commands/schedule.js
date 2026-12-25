'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted, denyUnlessPro } = require('../utils/permissions');
const { truncate } = require('../utils/text');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

module.exports = {
    name: 'schedule',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        if (await denyUnlessPro(interaction, config)) return;

        const sub = interaction.options.getSubcommand();

        if (sub === 'creer') {
            const channel = interaction.options.getChannel('salon');
            const message = interaction.options.getString('message');
            const intervalMinutes = interaction.options.getInteger('intervalle_minutes');
            const id = config.scheduledMessages.reduce((max, entry) => Math.max(max, entry.id), 0) + 1;

            config.scheduledMessages.push({
                id, channelId: channel.id, message, intervalMinutes,
                nextRun: Date.now() + intervalMinutes * 60 * 1000,
            });
            saveGuildConfig(interaction.guild.id);

            return interaction.reply({
                embeds: [new EmbedBuilder()
                    .setTitle('Message programmé créé')
                    .setDescription(`**#${id}** : envoi dans ${channel} toutes les **${intervalMinutes} minutes**.\n\n> ${message}`)
                    .setColor(COLORS.success)],
                flags: EPHEMERAL,
            });
        }

        if (sub === 'liste') {
            if (config.scheduledMessages.length === 0) return replyEphemeral(interaction, 'Aucun message programmé actif.');
            const lines = config.scheduledMessages.map((entry) => {
                const channel = interaction.guild.channels.cache.get(entry.channelId);
                return `**#${entry.id}** : ${channel ? channel.toString() : 'salon supprimé'} toutes les ${entry.intervalMinutes} min\n> ${truncate(entry.message, 100)}`;
            });
            return interaction.reply({
                embeds: [new EmbedBuilder()
                    .setTitle('Messages programmés')
                    .setDescription(lines.join('\n\n').slice(0, 4000))
                    .setColor('#3498DB')
                    .setFooter({ text: 'Utilise k!schedule supprimer pour en supprimer un.' })],
                flags: EPHEMERAL,
            });
        }

        const id = interaction.options.getInteger('id');
        const before = config.scheduledMessages.length;
        config.scheduledMessages = config.scheduledMessages.filter((entry) => entry.id !== id);
        if (config.scheduledMessages.length === before) return replyEphemeral(interaction, `Aucun message programmé avec l'ID #${id}.`);
        saveGuildConfig(interaction.guild.id);
        return replyEphemeral(interaction, `Message programmé #${id} supprimé.`);
    },
};
