'use strict';

const { antiSpam } = require('../config');

// Anti-spam / anti-flood par membre.
// Une "série" commence quand le membre dépasse la limite. Pendant la série, ses messages sont supprimés sans bruit :
// UN seul avertissement, UN seul cas dans l'historique, UN seul log. La récidive (plusieurs séries en 10 minutes) mène
// à un timeout de plus en plus long (voir handleSpam dans events/messageCreate.js).
const state = new Map(); // `${guildId}:${userId}` -> { stamps, last, episodeUntil, kind, history }

function entryFor(key) {
    let entry = state.get(key);
    if (!entry) {
        entry = { stamps: [], last: null, episodeUntil: 0, kind: null, history: [] };
        state.set(key, entry);
    }
    return entry;
}

// Retourne null si le message est normal, sinon { kind: 'spam' | 'flood', first, strikes, messages }.
//   first    : première détection de la série (c'est elle qui avertit, enregistre et logue)
//   strikes  : nombre de séries dans les 10 dernières minutes
//   messages : messages à supprimer [{ id, channelId }]
function checkSpamFlood(message) {
    const key = `${message.guild.id}:${message.author.id}`;
    const now = Date.now();
    const content = message.content.toLowerCase().trim();
    const entry = entryFor(key);
    const current = { id: message.id, channelId: message.channel.id };

    entry.stamps = entry.stamps.filter((stamp) => now - stamp.t < antiSpam.windowMs);
    entry.stamps.push({ t: now, content, ...current });

    // Série en cours : tout ce que le membre envoie encore est supprimé sans bruit.
    if (entry.episodeUntil > now) {
        entry.episodeUntil = now + antiSpam.episodeMs;
        entry.stamps = [];
        return { kind: entry.kind, first: false, strikes: entry.history.length, messages: [current] };
    }

    let kind = null;
    if (entry.stamps.length >= antiSpam.maxMessages) kind = 'spam';
    const previous = entry.last;
    if (previous && content === previous.content && now - previous.lastAt < antiSpam.floodWindowMs) {
        previous.count += 1;
        previous.lastAt = now;
        if (previous.count >= antiSpam.floodMaxIdentical) kind = kind || 'flood';
    } else {
        entry.last = { content, count: 1, lastAt: now };
    }
    if (!kind) return null;

    entry.history = entry.history.filter((t) => now - t < antiSpam.escalateWindowMs);
    entry.history.push(now);
    entry.episodeUntil = now + antiSpam.episodeMs;
    entry.kind = kind;
    // Spam : tous les messages de la fenêtre. Flood : seulement les messages identiques (pas un message normal envoyé juste avant).
    const messages = (kind === 'spam' ? entry.stamps : entry.stamps.filter((stamp) => stamp.content === content)).map(({ id, channelId }) => ({ id, channelId }));
    entry.stamps = [];
    entry.last = null;
    return { kind, first: true, strikes: entry.history.length, messages };
}

// Nettoyage périodique pour éviter une croissance infinie de la mémoire.
setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of state) {
        entry.history = entry.history.filter((t) => now - t < antiSpam.escalateWindowMs);
        if (entry.history.length === 0 && entry.episodeUntil < now && entry.stamps.every((stamp) => now - stamp.t > 60_000)) state.delete(key);
    }
}, 30_000).unref();

module.exports = { checkSpamFlood };
