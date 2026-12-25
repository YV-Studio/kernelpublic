'use strict';

// Boutons des tickets : ouvrir (tout le monde), fermer puis confirmer (créateur du ticket ou staff).

const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getGuildConfig } = require('../storage/guildConfig');
const { replyEphemeral, EPHEMERAL } = require('../utils/replies');
const tickets = require('../services/tickets');

async function open(interaction) {
    const config = getGuildConfig(interaction.guild.id);
    if (!config.isPro) return replyEphemeral(interaction, 'Les tickets sont un avantage Pro : ils ne sont pas disponibles sur ce serveur.');

    await interaction.deferReply({ flags: EPHEMERAL });
    const result = await tickets.openTicket(interaction.guild, interaction.member, config);
    return interaction.editReply(result.error ? { content: result.error } : { content: `Ticket ouvert : ${result.channel}` });
}

function ticketOfChannel(interaction, config) {
    const ticket = config.tickets.open[interaction.channelId];
    return ticket && !ticket.closing ? ticket : null;
}

async function askClose(interaction) {
    const config = getGuildConfig(interaction.guild.id);
    const ticket = ticketOfChannel(interaction, config);
    if (!ticket) return replyEphemeral(interaction, 'Ce salon n\'est pas un ticket ouvert.');
    if (!tickets.canClose(interaction.member, config, ticket)) return replyEphemeral(interaction, 'Seul le créateur du ticket ou le staff peut le fermer.');
    return interaction.reply({
        content: 'Fermer ce ticket ? Le salon sera supprimé.',
        components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(tickets.CONFIRM_ID).setLabel('Oui, fermer').setStyle(ButtonStyle.Danger)
        )],
        flags: EPHEMERAL,
    });
}

async function confirmClose(interaction) {
    const config = getGuildConfig(interaction.guild.id);
    const ticket = ticketOfChannel(interaction, config);
    if (!ticket) return interaction.update({ content: 'Ce ticket est déjà fermé.', components: [] });
    if (!tickets.canClose(interaction.member, config, ticket)) return interaction.update({ content: 'Seul le créateur du ticket ou le staff peut le fermer.', components: [] });
    await interaction.update({ content: 'Fermeture en cours...', components: [] });
    await tickets.closeTicket(interaction.channel, interaction.user, config);
    return null;
}

async function handle(interaction) {
    if (!interaction.isButton()) return false;
    if (interaction.customId === tickets.OPEN_ID) return open(interaction).then(() => true);
    if (interaction.customId === tickets.CLOSE_ID) return askClose(interaction).then(() => true);
    if (interaction.customId === tickets.CONFIRM_ID) return confirmClose(interaction).then(() => true);
    return false;
}

module.exports = { handle };
