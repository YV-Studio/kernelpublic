'use strict';

const { EmbedBuilder } = require('discord.js');
const { getGuildConfig } = require('../storage/guildConfig');
const { replyEphemeral } = require('../utils/replies');
const { getSortedPaliers } = require('../services/routeGame');
const { truncate } = require('../utils/text');

module.exports = {
    name: 'paliers',
    execute(interaction) {
        const config = getGuildConfig(interaction.guild.id);
        const paliers = getSortedPaliers(config);
        if (paliers.length === 0) return replyEphemeral(interaction, 'Aucun palier configuré. Utilise `k!addpalier` pour en créer.');

        const count = config.routeState.count;
        const lines = paliers.map((p) =>
            `${count >= p.goal ? '[atteint]' : '[à venir]'} **Palier ${p.step}** : atteindre **${p.goal}** -> ${p.title} (+${p.coins} pièces)` +
            (p.description ? `\n> *${p.description}*` : ''));

        return interaction.reply({ embeds: [
            new EmbedBuilder()
                .setTitle('Route de l\'Infini : tous les paliers')
                .setDescription(truncate(lines.join('\n\n'), 4000))
                .setColor('#FF6600')
                .setFooter({ text: `Compteur actuel : ${count} | [atteint] = déjà franchi par le compteur global` })
                .setTimestamp(),
        ] });
    },
};
