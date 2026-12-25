'use strict';

const REQUEST_TIMEOUT_MS = 10_000;

// Requête JSON avec délai maximal : une API qui ne répond pas ne doit jamais bloquer les tâches de fond.
async function fetchJson(url, options = {}) {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    let data = null;
    try {
        data = await response.json();
    } catch {
        // Corps vide ou non JSON : le statut HTTP est exploité par l'appelant.
    }
    return { status: response.status, ok: response.ok, data };
}

// Transforme le réglage de ping d'un serveur ('none', 'everyone', 'here' ou ID de rôle)
// en contenu de message et en liste de mentions autorisées.
function buildPing(ping) {
    if (!ping || ping === 'none') return {};
    if (ping === 'everyone') return { content: '@everyone', allowedMentions: { parse: ['everyone'] } };
    if (ping === 'here') return { content: '@here', allowedMentions: { parse: ['everyone'] } };
    const match = /(\d{17,20})/.exec(ping);
    if (match) return { content: `<@&${match[1]}>`, allowedMentions: { roles: [match[1]] } };
    return {};
}

function describePing(ping) {
    if (!ping || ping === 'none') return 'Aucun';
    if (ping === 'everyone') return '@everyone';
    if (ping === 'here') return '@here';
    const match = /(\d{17,20})/.exec(ping);
    return match ? `<@&${match[1]}>` : 'Aucun';
}

module.exports = { fetchJson, buildPing, describePing };
