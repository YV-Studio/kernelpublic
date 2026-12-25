'use strict';

// Émojis d'application : ajoutés dans le portail développeur Discord (Applications > ton bot > Emojis),
// ils sont utilisables par le bot dans tous les serveurs. Le code les retrouve par leur nom.
// Si un émoji n'existe pas encore, l'affichage se fait simplement sans icône.

const logger = require('../utils/logger');
const { time } = require('../config');

const REFRESH_AFTER_MS = 5 * time.MINUTE;
const cache = new Map();
let loadedAt = 0;
let loading = null;

async function refresh(client) {
    try {
        const emojis = await client.application.emojis.fetch();
        cache.clear();
        for (const emoji of emojis.values()) cache.set(emoji.name, emoji);
        loadedAt = Date.now();
    } catch (error) {
        logger.warn('emojis', 'Lecture des émojis d\'application impossible', error);
        loadedAt = Date.now() - REFRESH_AFTER_MS + time.MINUTE; // nouvel essai dans une minute
    }
}

// Recharge la liste si elle date de plus de 5 minutes (un émoji ajouté apparaît ainsi sans redémarrage).
async function ensureEmojis(client) {
    if (Date.now() - loadedAt < REFRESH_AFTER_MS) return;
    loading ||= refresh(client).finally(() => { loading = null; });
    await loading;
}

// Texte à insérer dans un message ("" si l'émoji n'existe pas).
const emojiText = (name) => cache.get(name)?.toString() || '';

// Valeur de la propriété `emoji` d'une option de menu (undefined si l'émoji n'existe pas).
function emojiOption(name) {
    const emoji = cache.get(name);
    return emoji ? { id: emoji.id, name: emoji.name, animated: Boolean(emoji.animated) } : undefined;
}

module.exports = { ensureEmojis, emojiText, emojiOption };
