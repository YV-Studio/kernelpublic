'use strict';

const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { getGuildConfig } = require('../storage/guildConfig');
const { NEW_BUTTON_ID, NOTICE } = require('../services/confessions');

module.exports = {
    name: 'confession',
    execute(interaction) {
        if (!getGuildConfig(interaction.guild.id).confessionChannelId) {
            return replyEphemeral(interaction, 'Aucun salon configuré. Un administrateur doit utiliser `k!setconfession`.');
        }
        // Le message de commande est supprimé : il ne doit pas rester associé à la confession qui suivra.
        interaction.deleteInvocation();
        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setTitle('Confession anonyme')
                .setDescription('Clique sur le bouton pour écrire ta confession.\n\n' + NOTICE + '\nElle est publiée après un délai aléatoire (quelques minutes). Les liens et les mots interdits sont refusés.')
                .setColor(COLORS.blurple)],
            components: [new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(NEW_BUTTON_ID).setLabel('Faire une confession').setStyle(ButtonStyle.Secondary)
            )],
            flags: EPHEMERAL,
        });
    },
};
