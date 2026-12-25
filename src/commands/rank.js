'use strict';

const { EmbedBuilder } = require('discord.js');
const { getGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPro } = require('../utils/permissions');
const { replyEphemeral } = require('../utils/replies');
const { progressBar } = require('../utils/text');
const { xpForLevel, levelFromXp } = require('../services/levels');

module.exports = {
    name: 'rank',
    async execute(interaction) {
        const config = getGuildConfig(interaction.guild.id);
        if (await denyUnlessPro(interaction, config)) return;
        if (!config.levelsEnabled) return replyEphemeral(interaction, 'Les niveaux sont désactivés sur ce serveur.');

        const target = interaction.options.getUser('membre') || interaction.user;
        const xp = config.levelXp[target.id] || 0;
        const level = levelFromXp(xp);
        const currentLevelXp = xpForLevel(level);
        const nextLevelXp = xpForLevel(level + 1);
        const ratio = (xp - currentLevelXp) / (nextLevelXp - currentLevelXp);

        return interaction.reply({ embeds: [
            new EmbedBuilder()
                .setTitle(`Niveau de ${target.username}`)
                .setThumbnail(target.displayAvatarURL())
                .setDescription(`\`${progressBar(ratio)}\``)
                .addFields(
                    { name: 'Niveau', value: `${level}`, inline: true },
                    { name: 'XP', value: `${xp} / ${nextLevelXp}`, inline: true },
                )
                .setColor('#3498DB'),
        ] });
    },
};
