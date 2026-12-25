'use strict';

const { EmbedBuilder } = require('discord.js');
const { replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { getSortedPaliers, penalties } = require('../services/routeGame');

module.exports = {
    name: 'setroute',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        const channel = interaction.options.getChannel('salon');

        config.routeChannelId = channel.id;
        saveGuildConfig(interaction.guild.id);

        const paliers = getSortedPaliers(config);
        const first = paliers[0];
        const sent = await channel.send({ embeds: [
            new EmbedBuilder()
                .setTitle('Route de l\'Infini : départ')
                .setDescription(
                    '**Comment ça marche ?**\n' +
                    'Comptez ensemble à la suite : **1, 2, 3, 4...**\n' +
                    'Chaque chiffre correct = **+1 pièce**.\n' +
                    'Atteindre un palier = **pièces bonus et titre exclusif**.\n\n' +
                    '**Règles :**\n' +
                    '- Tu ne peux pas écrire deux fois de suite.\n' +
                    `- Mauvais chiffre : retour à **0** et -${penalties.WRONG_NUMBER_PENALTY} pièces.\n` +
                    `- Double message : retour à **0** et -${penalties.DOUBLE_POST_PENALTY} pièces.\n\n` +
                    (first
                        ? `**Premier palier :** atteindre **${first.goal}** pour décrocher **${first.title}** (+${first.coins} pièces)\n\n`
                        : '*Aucun palier configuré. Utilise `k!addpalier` pour en créer.*\n\n') +
                    '**Commencez par écrire** `1` !'
                )
                .setColor('#FF6600')
                .setFooter({ text: `${paliers.length} palier(s) disponible(s)` })
                .setTimestamp(),
        ] }).catch(() => null);

        return replyEphemeral(interaction, sent
            ? `Le salon ${channel} est maintenant la Route de l'Infini.`
            : `Salon enregistré, mais impossible d'y envoyer le message d'introduction (permissions manquantes dans ${channel} ?).`);
    },
};
