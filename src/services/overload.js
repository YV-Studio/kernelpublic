'use strict';

const { overload } = require('../config');
const logger = require('../utils/logger');

// Limite de débit par membre : un membre qui envoie trop de commandes d'affilée est bloqué quelques
// secondes. Cela ne touche jamais les autres membres ni les autres serveurs.
const attempts = new Map(); // userId -> { stamps, lockedUntil, notified }

// À appeler pour chaque commande d'un membre. Retourne null si la commande peut s'exécuter, sinon
// { remaining, notify } : `notify` n'est vrai qu'une fois par blocage, pour ne pas répondre à chaque message.
function checkCommandRate(userId) {
    const now = Date.now();
    const entry = attempts.get(userId) || { stamps: [], lockedUntil: 0, notified: false };
    entry.stamps = entry.stamps.filter((stamp) => now - stamp < overload.windowMs);
    entry.stamps.push(now);
    attempts.set(userId, entry);

    if (now >= entry.lockedUntil && entry.stamps.length > overload.threshold) {
        entry.lockedUntil = now + overload.durationMs;
        entry.notified = false;
        logger.warn('overload', `Membre ${userId} bloqué ${overload.durationMs / 1000}s : ${entry.stamps.length} commandes en ${overload.windowMs} ms`);
    }
    if (now >= entry.lockedUntil) return null;

    const notify = !entry.notified;
    entry.notified = true;
    return { remaining: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)), notify };
}

function isExempt(commandName) {
    return overload.exemptCommands.includes(commandName);
}

// Nettoyage : les membres inactifs ne restent pas en mémoire.
setInterval(() => {
    const now = Date.now();
    for (const [userId, entry] of attempts) {
        if (now >= entry.lockedUntil && entry.stamps.every((stamp) => now - stamp >= overload.windowMs)) attempts.delete(userId);
    }
}, 60 * 1000).unref();

module.exports = { checkCommandRate, isExempt };
