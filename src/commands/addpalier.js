'use strict';

const { EmbedBuilder } = require('discord.js');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { getSortedPaliers } = require('../services/routeGame');

module.exports = {
    name: 'addpalier',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'ModerateMembers', 'Permission Modérateur requise.')) return;
        const config = getGuildConfig(interaction.guild.id);

        const goal = interaction.options.getInteger('objectif');
        const title = interaction.options.getString('titre');
        const coins = interaction.options.getInteger('pieces');
        const description = interaction.options.getString('description') || '';

        if (config.routePaliers.some((p) => p.goal === goal)) {
            return replyEphemeral(interaction, `Un palier avec l'objectif **${goal}** existe déjà. Supprime-le d'abord avec \`k!removepalier\`.`);
        }
        config.routePaliers.push({ goal, title, coins, description });
        saveGuildConfig(interaction.guild.id);

        const paliers = getSortedPaliers(config);
        const step = paliers.find((p) => p.goal === goal)?.step || '?';
        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setTitle('Palier ajouté')
                .setColor('#00FF88')
                .addFields(
                    { name: 'Étape', value: `#${step}`, inline: true },
                    { name: 'Objectif', value: `Atteindre **${goal}**`, inline: true },
                    { name: 'Titre', value: title, inline: true },
                    { name: 'Récompense', value: `${coins} pièces`, inline: true },
                    { name: 'Description', value: description || '*Aucune*', inline: true },
                )
                .setFooter({ text: `${paliers.length} palier(s) au total` })
                .setTimestamp()],
            flags: EPHEMERAL,
        });
    },
};
