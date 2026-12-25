'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { limits } = require('../config');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

const FOR_ID = 'suggestion_vote_for';
const AGAINST_ID = 'suggestion_vote_against';

function buildVoteRow(votes = { for: [], against: [] }) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(FOR_ID).setLabel(`Pour (${votes.for.length})`).setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(AGAINST_ID).setLabel(`Contre (${votes.against.length})`).setStyle(ButtonStyle.Danger)
    );
}

function registerSuggestion(guildId, messageId) {
    const config = getGuildConfig(guildId);
    config.suggestionVotes[messageId] = { for: [], against: [] };
    const ids = Object.keys(config.suggestionVotes);
    for (const staleId of ids.slice(0, Math.max(0, ids.length - limits.suggestionVotes))) {
        delete config.suggestionVotes[staleId];
    }
    saveGuildConfig(guildId);
}

// Gère un vote sur une suggestion. Retourne true si l'interaction a été traitée.
async function handleVote(interaction) {
    if (!interaction.isButton() || (interaction.customId !== FOR_ID && interaction.customId !== AGAINST_ID)) return false;

    const config = getGuildConfig(interaction.guild.id);
    const votes = config.suggestionVotes[interaction.message.id];
    if (!votes) {
        await interaction.reply({ content: 'Cette suggestion n\'est plus suivie (trop ancienne).', flags: 64 });
        return true;
    }

    const side = interaction.customId === FOR_ID ? 'for' : 'against';
    const other = side === 'for' ? 'against' : 'for';
    const userId = interaction.user.id;

    votes[other] = votes[other].filter((id) => id !== userId);
    if (votes[side].includes(userId)) votes[side] = votes[side].filter((id) => id !== userId);
    else votes[side].push(userId);
    saveGuildConfig(interaction.guild.id);

    await interaction.update({ components: [buildVoteRow(votes)] });
    return true;
}

module.exports = { buildVoteRow, registerSuggestion, handleVote };
