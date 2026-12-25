'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { getGuildConfig } = require('../storage/guildConfig');
const { replyEphemeral } = require('../utils/replies');
const { buildVoteRow, registerSuggestion } = require('../services/suggestions');

module.exports = {
    name: 'suggestion',
    async execute(interaction) {
        const config = getGuildConfig(interaction.guild.id);
        if (!config.suggestionChannelId) return replyEphemeral(interaction, 'Aucun salon de suggestions configuré. Demande à un administrateur d\'utiliser `k!setsuggestion`.');
        const channel = interaction.guild.channels.cache.get(config.suggestionChannelId);
        if (!channel) return replyEphemeral(interaction, 'Salon de suggestions introuvable.');

        const message = await channel.send({
            embeds: [new EmbedBuilder()
                .setTitle('Nouvelle suggestion')
                .setDescription(interaction.options.getString('idee'))
                .setColor(COLORS.primary)
                .setAuthor({ name: interaction.user.tag, iconURL: interaction.user.displayAvatarURL() })
                .setTimestamp()],
            components: [buildVoteRow()],
            allowedMentions: { parse: [] },
        }).catch(() => null);
        if (!message) return replyEphemeral(interaction, 'Impossible d\'envoyer la suggestion (permissions manquantes dans le salon de suggestions).');

        registerSuggestion(interaction.guild.id, message.id);
        return replyEphemeral(interaction, 'Ta suggestion a été envoyée.');
    },
};
