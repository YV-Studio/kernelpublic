'use strict';

const { EmbedBuilder } = require('discord.js');
const { getGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPro } = require('../utils/permissions');
const { replyEphemeral } = require('../utils/replies');
const { rankMembers, positionOf } = require('../services/levels');

const MEDALS = ['1.', '2.', '3.'];

// k!leaderboard : top 10 des niveaux du serveur, et la place de la personne qui demande.
module.exports = {
    name: 'leaderboard',
    async execute(interaction) {
        const config = getGuildConfig(interaction.guild.id);
        if (await denyUnlessPro(interaction, config)) return;
        if (!config.levelsEnabled) return replyEphemeral(interaction, 'Les niveaux sont désactivés sur ce serveur.');

        const top = rankMembers(config, 10);
        if (top.length === 0) return replyEphemeral(interaction, 'Personne n\'a encore gagné d\'XP.');

        const lines = top.map((entry, index) => `**${MEDALS[index] || `${index + 1}.`}** <@${entry.userId}> : niveau **${entry.level}** (${entry.xp} XP)`);
        const mine = positionOf(config, interaction.user.id);
        const footer = mine ? `Ta place : ${mine} sur ${Object.values(config.levelXp).filter((xp) => xp > 0).length}` : 'Tu n\'as pas encore d\'XP';
        return interaction.reply({ embeds: [
            new EmbedBuilder().setTitle('Classement des niveaux').setDescription(lines.join('\n')).setColor('#3498DB').setFooter({ text: footer }),
        ], allowedMentions: { parse: [] } });
    },
};
