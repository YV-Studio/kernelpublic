'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL } = require('../utils/replies');
const { formatVoiceTime } = require('../utils/text');
const { getGuildConfig } = require('../storage/guildConfig');

module.exports = {
    name: 'mystats',
    execute(interaction) {
        const config = getGuildConfig(interaction.guild.id);
        const userId = interaction.user.id;

        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setTitle(`Tes statistiques sur ${interaction.guild.name}`)
                .setThumbnail(interaction.user.displayAvatarURL())
                .addFields(
                    { name: 'Messages envoyés', value: `${config.messageCount[userId] || 0}`, inline: true },
                    { name: 'Temps en vocal', value: formatVoiceTime(config.voiceTime[userId] || 0), inline: true },
                    { name: 'Avertissements', value: `${config.warnings[userId]?.length || 0}`, inline: true },
                )
                .setColor(COLORS.primary)
                .setTimestamp()],
            flags: EPHEMERAL,
        });
    },
};
