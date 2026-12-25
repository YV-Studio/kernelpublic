'use strict';

// Détection de mots interdits et de liens dans un message.
// - Un mot interdit ne bloque que le MOT entier : "con" ne bloque plus "concert". Pour viser un début, une fin ou un
//   morceau de mot, on met des étoiles : "insult*" (début), "*ard" (fin), "*mot*" (partout).
// - Majuscules, accents et caractères invisibles ne servent plus à contourner un filtre.

const ZERO_WIDTH = /[\u200B-\u200F\u2060\uFEFF\u00AD]/g;
const WORD_CHAR = '[\\p{L}\\p{N}]';

function normalize(text) {
    return String(text ?? '')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(ZERO_WIDTH, '')
        .toLowerCase()
        .replace(/\s+/g, ' ');
}

const escapeRegex = (text) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
const patterns = new Map();

function wordPattern(entry) {
    const raw = normalize(entry).trim();
    if (patterns.has(raw)) return patterns.get(raw);
    const core = raw.replace(/^\*+|\*+$/g, '');
    let pattern = null;
    if (core) {
        const body = escapeRegex(core).replace(/\*/g, `${WORD_CHAR}*`);
        const left = raw.startsWith('*') ? '' : `(?<!${WORD_CHAR})`;
        const right = raw.endsWith('*') ? '' : `(?!${WORD_CHAR})`;
        pattern = new RegExp(left + body + right, 'u');
    }
    if (patterns.size > 2000) patterns.clear();
    patterns.set(raw, pattern);
    return pattern;
}

// Retourne le premier mot interdit trouvé dans le texte, ou null.
function findBannedWord(content, words) {
    if (!content || !words?.length) return null;
    const text = normalize(content);
    for (const word of words) {
        const pattern = wordPattern(word);
        if (pattern && pattern.test(text)) return word;
    }
    return null;
}

// Vérifie un mot que le staff veut interdire. Retourne un message d'erreur, ou null si le mot est correct.
function checkBannedWord(word) {
    const core = normalize(word).trim().replace(/^\*+|\*+$/g, '');
    if (core.length < 2) return 'Le mot doit faire au moins 2 caractères (sans les étoiles).';
    if (core.length > 50) return 'Le mot est trop long (50 caractères au maximum).';
    return null;
}

// ----- Liens -----

const SHORT_TLDS = 'com|fr|net|org|io|gg|xyz|tv|ly|tk|ml|cc|link|shop|site|online|club|live|store|top|info|app|dev';
const INVITE = /(?:discord(?:app)?\s*\.\s*(?:gg|io|me|li)\b|dsc\s*\.\s*gg\b|discord(?:app)?\s*\.\s*com\s*\/\s*invite)/;
const URL_START = /(?:https?:\/\/|www\s*\.\s*[a-z0-9-]+\s*\.\s*[a-z]{2,})/;
const BARE_DOMAIN = new RegExp(`(?<![@\\w.-])(?:[a-z0-9][a-z0-9-]{1,62}\\.)+(?:${SHORT_TLDS})(?![a-z0-9-])`);

// Retourne { kind: 'invite' | 'link' } si le message contient un lien (https://, www., discord.gg, nom de domaine), sinon null.
function detectLink(content) {
    if (!content) return null;
    // "discord[.]gg" ou "site(.)com" : écritures utilisées pour contourner les filtres.
    const text = normalize(content).replace(/[[({]\s*\.\s*[\])}]/g, '.');
    if (INVITE.test(text)) return { kind: 'invite' };
    if (URL_START.test(text) || BARE_DOMAIN.test(text)) return { kind: 'link' };
    return null;
}

module.exports = { normalize, findBannedWord, checkBannedWord, detectLink };
