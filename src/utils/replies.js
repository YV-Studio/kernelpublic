'use strict';

const { MessageFlags } = require('discord.js');

const EPHEMERAL = MessageFlags.Ephemeral;

function replyEphemeral(interaction, content) {
    return interaction.reply({ content, flags: EPHEMERAL });
}

// Répond à une interaction quel que soit son état (déjà répondue, différée ou neuve).
async function safeReply(interaction, payload) {
    const options = typeof payload === 'string' ? { content: payload } : payload;
    const withFlags = { ...options, flags: EPHEMERAL };
    try {
        if (interaction.deferred || interaction.replied) return await interaction.followUp(withFlags);
        return await interaction.reply(withFlags);
    } catch {
        return null;
    }
}

module.exports = { EPHEMERAL, replyEphemeral, safeReply };
