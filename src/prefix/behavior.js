'use strict';

const { time } = require('../config');

// Avec les commandes slash, certaines réponses étaient "éphémères" (visibles par l'auteur seul).
// Un message de salon est visible de tous : pour ces commandes, les réponses éphémères sont donc
// envoyées en message privé. Clé : "commande" ou "commande:sous-commande".
const PRIVATE_REPLIES = new Set([
    'viewserv',
    'testbackup',
    'dashboard',
    'donnees',
    'config',
    'modlogs',
    'listwords',
    'keyword:liste',
    'moderation:warnings',
    'moderation:sanctions',
    'moderation:cas',
    'audit',
    'escalade:voir',
    'levels:voir',
    'verification:voir',
    'verification:question',
    'ticket:config',
]);

// Messages qui se suppriment seuls après un délai (panneaux de configuration et de confession).
const TEMPORARY_REPLIES = new Map([
    ['youtube-set', 10 * time.MINUTE],
    ['reactionrole', 10 * time.MINUTE],
    ['reglement:editer', 10 * time.MINUTE],
    ['panneau', time.MINUTE],
    ['twitch:dashboard', 10 * time.MINUTE],
    ['confession', 2 * time.MINUTE],
    ['moderation:clear', 8 * 1000],
]);

module.exports = { PRIVATE_REPLIES, TEMPORARY_REPLIES };
