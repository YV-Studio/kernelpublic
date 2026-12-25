'use strict';

const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPermitted, denyUnlessPro } = require('../utils/permissions');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { buildGoodbyeEmbed } = require('../services/greetings');

module.exports = {
    name: 'setgoodbye',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        if (await denyUnlessPro(interaction, config)) return;

        const channel = interaction.options.getChannel('salon');
        const message = interaction.options.getString('message');

        if (!channel) {
            config.goodbyeChannelId = null;
            saveGuildConfig(interaction.guild.id);
            return replyEphemeral(interaction, 'Message d\'au revoir désactivé.');
        }

        config.goodbyeChannelId = channel.id;
        config.goodbyeMessage = message || null;
        saveGuildConfig(interaction.guild.id);

        return interaction.reply({
            content: `Message d'au revoir configuré dans ${channel}. Aperçu :`,
            embeds: [buildGoodbyeEmbed(interaction.guild, interaction.user, config, message)],
            flags: EPHEMERAL,
        });
    },
};
