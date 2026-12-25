'use strict';

const { EmbedBuilder } = require('discord.js');

const COLORS = {
    primary: '#00AAFF',
    success: '#2ECC71',
    danger: '#E74C3C',
    warning: '#FFA500',
    neutral: '#888888',
    gold: '#FFD700',
    blurple: '#5865F2',
};

function getEmbedColor(config, fallback = COLORS.success) {
    return config.embedColor || fallback;
}

function buildProRequiredEmbed() {
    return new EmbedBuilder()
        .setTitle('Fonctionnalité réservée à la version Pro')
        .setDescription(
            'Cette commande fait partie de la **version Pro** du bot, activée uniquement sur certains serveurs partenaires.\n' +
            'Contacte le propriétaire du bot si tu penses que ton serveur devrait en bénéficier.'
        )
        .setColor(COLORS.gold);
}

module.exports = { COLORS, getEmbedColor, buildProRequiredEmbed };
