'use strict';

const { EmbedBuilder } = require('discord.js');
const { getGuildConfig } = require('../storage/guildConfig');
const { replyEphemeral } = require('../utils/replies');
const { getSortedPaliers, getProgress, stepOf } = require('../services/routeGame');

module.exports = {
    name: 'routetop',
    execute(interaction) {
        const config = getGuildConfig(interaction.guild.id);
        const userIds = Object.keys(config.routeProgress);
        if (userIds.length === 0) return replyEphemeral(interaction, 'Personne n\'a encore progressé sur la Route de l\'Infini.');

        const paliers = getSortedPaliers(config);
        const ranking = userIds
            .map((userId) => {
                const progress = getProgress(config, userId);
                return { userId, step: stepOf(progress, paliers), totalCounted: progress.totalCounted || 0 };
            })
            .sort((a, b) => b.step - a.step || b.totalCounted - a.totalCounted)
            .slice(0, 10);

        const lines = ranking.map((entry, index) => {
            const palier = paliers.find((p) => p.step === entry.step);
            return `**${index + 1}.** <@${entry.userId}> : **${palier ? palier.title : 'Débutant'}** (palier ${entry.step}) - ${entry.totalCounted} chiffres`;
        });

        return interaction.reply({ embeds: [
            new EmbedBuilder()
                .setTitle('Classement de la Route de l\'Infini')
                .setDescription(lines.join('\n'))
                .setColor('#FF6600')
                .setFooter({ text: `Record du salon : ${config.routeState.record} | ${paliers.length} palier(s)` })
                .setTimestamp(),
        ] });
    },
};
