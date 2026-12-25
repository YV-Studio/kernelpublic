'use strict';

const { time } = require('../config');

function truncate(value, max) {
    const text = String(value ?? '');
    return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}

function applyTemplate(template, variables) {
    return String(template).replace(/\{(\w+)\}/g, (match, key) =>
        Object.prototype.hasOwnProperty.call(variables, key) ? String(variables[key]) : match);
}

function formatUptime(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    return `${h}h ${m}m ${s}s`;
}

function formatRemaining(ms) {
    const hours = Math.floor(ms / time.HOUR);
    const minutes = Math.ceil((ms % time.HOUR) / time.MINUTE);
    return `${hours}h ${minutes}min`;
}

function formatVoiceTime(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    return `${h}h ${m}m`;
}

function isValidHttpUrl(value) {
    try {
        const url = new URL(value);
        return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
        return false;
    }
}

// Les anciennes versions du bot préfixaient les salons verrouillés par un symbole suivi d'un tiret.
// Cette fonction retire uniquement ce préfixe, sans toucher aux symboles choisis par les administrateurs.
function stripLegacyLockPrefix(name) {
    return String(name).replace(/^\p{Extended_Pictographic}\uFE0F?-/u, '');
}

// Convertit une durée saisie ("30s", "10m", "2h", "1d") en millisecondes. Retourne null si invalide.
function parseDuration(input) {
    const match = /^(\d+)\s*([smhd])$/i.exec(String(input).trim());
    if (!match) return null;
    const unit = { s: 1000, m: time.MINUTE, h: time.HOUR, d: time.DAY }[match[2].toLowerCase()];
    return Number(match[1]) * unit;
}

function progressBar(ratio, width = 20) {
    const filled = Math.max(0, Math.min(width, Math.round(ratio * width)));
    return `[${'#'.repeat(filled)}${'-'.repeat(width - filled)}]`;
}

function shuffle(items) {
    const array = [...items];
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

module.exports = {
    truncate, applyTemplate, formatUptime, formatRemaining, formatVoiceTime,
    isValidHttpUrl, stripLegacyLockPrefix, parseDuration, progressBar, shuffle,
};
