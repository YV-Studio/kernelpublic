'use strict';

const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { economy } = require('../config');
const { COLORS } = require('../utils/embeds');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPermitted } = require('../utils/permissions');
const { replyEphemeral } = require('../utils/replies');
const { NEW_BUTTON_ID } = require('../interactions/confessions');

module.exports = {
    name: 'setconfession',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const channel = interaction.options.getChannel('salon');
        const config = getGuildConfig(interaction.guild.id);
        config.confessionChannelId = channel.id;
        saveGuildConfig(interaction.guild.id);

        const panel = await channel.send({
            embeds: [new EmbedBuilder()
                .setTitle('Confessions anonymes')
                .setDescription(
                    'Partage tes pensées en toute anonymité.\nPersonne ne saura que c\'est toi.\n\n' +
                    'Un fil de discussion anonyme s\'ouvre sous chaque confession.\n' +
                    'Appuie sur le bouton ci-dessous pour commencer.'
                )
                .setColor(COLORS.blurple)
                .setFooter({ text: `+${economy.coinsPerConfessionLike} pièces par like reçu` })],
            components: [new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(NEW_BUTTON_ID).setLabel('Faire une confession').setStyle(ButtonStyle.Secondary)
            )],
        }).catch(() => null);

        return replyEphemeral(interaction, panel
            ? `Salon de confessions défini : ${channel}`
            : `Salon enregistré, mais je n'ai pas pu y envoyer le panneau : vérifie ma permission \`Envoyer des messages\` dans ${channel}.`);
    },
};
