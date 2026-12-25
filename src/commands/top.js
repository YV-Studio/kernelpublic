'use strict';

const { EmbedBuilder } = require('discord.js');
const { getGuildConfig } = require('../storage/guildConfig');
const { replyEphemeral } = require('../utils/replies');

module.exports = {
    name: 'top',
    execute(interaction) {
        const config = getGuildConfig(interaction.guild.id);
        const ranking = Object.entries(config.messageCount).sort((a, b) => b[1] - a[1]).slice(0, 10);
        if (ranking.length === 0) return replyEphemeral(interaction, 'Aucune donnée de messages pour l\'instant.');

        const lines = ranking.map(([userId, count], index) => `**${index + 1}.** <@${userId}> : **${count}** messages`);
        return interaction.reply({ embeds: [
            new EmbedBuilder().setTitle('Top 10 des membres les plus actifs').setDescription(lines.join('\n')).setColor('#FFD700').setTimestamp(),
        ] });
    },
};
