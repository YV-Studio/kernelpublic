'use strict';

const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPermitted, denyUnlessPro } = require('../utils/permissions');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { buildWelcomeEmbed } = require('../services/greetings');

module.exports = {
    name: 'setwelcome',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        if (await denyUnlessPro(interaction, config)) return;

        const channel = interaction.options.getChannel('salon');
        const message = interaction.options.getString('message');

        if (!channel) {
            config.welcomeChannelId = null;
            saveGuildConfig(interaction.guild.id);
            return replyEphemeral(interaction, 'Message de bienvenue désactivé.');
        }

        config.welcomeChannelId = channel.id;
        config.welcomeMessage = message || null;
        saveGuildConfig(interaction.guild.id);

        return interaction.reply({
            content: `Message de bienvenue configuré dans ${channel}. Aperçu :`,
            embeds: [buildWelcomeEmbed(interaction.guild, interaction.user, config, message)],
            flags: EPHEMERAL,
        });
    },
};
