'use strict';

// Demandes « Mes données » faites sur le site par une personne connectée. Elles ne portent que sur ELLE : l'identifiant vient de sa
// session, vérifiée par le site, et aucune demande ne peut viser quelqu'un d'autre.

const privacy = require('../privacy');

const MAX_EXPORT_BYTES = 1_500_000;

function applyPrivacyAction(action) {
    const { userId, value: op } = action;
    if (!/^\d{17,20}$/.test(String(userId))) return { ok: false, message: 'Demande invalide' };

    if (op === 'status') return { ok: true, data: { optedOut: privacy.isOptedOut(userId) } };
    if (op === 'export') {
        const data = privacy.exportUserData(userId);
        if (Buffer.byteLength(JSON.stringify(data)) > MAX_EXPORT_BYTES) return { ok: false, message: 'Export trop gros pour le site : écris k!donnees exporter au bot en message privé.' };
        return { ok: true, data };
    }
    if (op === 'erase') {
        const { guildIds, kept } = privacy.eraseUserData(userId);
        return { ok: true, data: { servers: guildIds.length, kept }, guildIds };
    }
    if (op === 'optout' || op === 'optin') {
        privacy.setOptOut(userId, op === 'optout');
        return { ok: true, data: { optedOut: op === 'optout' } };
    }
    return { ok: false, message: 'Action inconnue' };
}

module.exports = { applyPrivacyAction };
