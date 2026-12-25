'use strict';

const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { COLORS } = require('../utils/embeds');

const ACCEPT_ID = 'rules_accept';
const EDIT_ID = 'rules_edit';
const MODAL_ID = 'rules_modal';

// Limites du formulaire de modification (le texte et la phrase doivent tenir ensemble dans les 4096 caractères d'un embed).
const LIMITS = { title: 100, text: 3600, confirmation: 300, buttonLabel: 80 };

// Message du règlement : embed (titre, texte, phrase de confirmation en petit) + bouton vert.
function buildRulesMessage(rules) {
    const description = rules.confirmation ? `${rules.text}\n\n-# ${rules.confirmation}` : rules.text;
    return {
        embeds: [new EmbedBuilder().setTitle(rules.title).setDescription(description).setColor(COLORS.primary)],
        components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(ACCEPT_ID).setLabel(rules.buttonLabel).setStyle(ButtonStyle.Success)
        )],
    };
}

// Met à jour le message déjà publié, s'il existe encore. Retourne true si la modification a réussi.
async function refreshPublishedRules(guild, rules) {
    if (!rules.channelId || !rules.messageId) return false;
    const channel = guild.channels.cache.get(rules.channelId);
    if (!channel?.messages) return false;
    const message = await channel.messages.fetch(rules.messageId).catch(() => null);
    if (!message) return false;
    return message.edit(buildRulesMessage(rules)).then(() => true, () => false);
}

module.exports = { ACCEPT_ID, EDIT_ID, MODAL_ID, LIMITS, buildRulesMessage, refreshPublishedRules };
