'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');

module.exports = {
    name: 'avatar',
    execute(interaction) {
        const user = interaction.options.getUser('membre') || interaction.user;
        return interaction.reply({ embeds: [
            new EmbedBuilder()
                .setTitle(`Avatar de ${user.username}`)
                .setImage(user.displayAvatarURL({ size: 1024 }))
                .setColor(COLORS.primary),
        ] });
    },
};
