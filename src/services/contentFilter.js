'use strict';

const { findBannedWord, detectLink } = require('./textMatch');

// Les textes choisis par les membres et affichés par le bot (nom ou statut d'un vocal, modèle de nom)
// passent par les mêmes règles que les messages : mots interdits du serveur, liens et invitations Discord.
// Retourne une raison lisible, ou null si le texte est propre.
function unsafeText(config, text) {
    const value = String(text || '');
    if (!value) return null;
    if (detectLink(value)) return 'les liens et invitations ne sont pas autorisés dans ce texte';
    if (findBannedWord(value, config.bannedWords || [])) return 'ce texte contient un mot interdit sur ce serveur';
    return null;
}

module.exports = { unsafeText };
