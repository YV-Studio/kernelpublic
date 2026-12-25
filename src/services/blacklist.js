'use strict';

// Blacklist GLOBALE tenue par le propriétaire du bot (tableau de bord, onglet Bot) :
//  - membres : ne peuvent plus utiliser aucune commande ni aucun bouton du bot, nulle part ;
//  - serveurs : le bot les quitte et refuse d'y revenir.
// Le propriétaire du bot n'est jamais blacklistable. Rangée dans global_data.json (agarder/).

const { globalData, saveGlobalData } = require('../storage/globalData');
const { OWNER_ID } = require('../config');
const { legalUrl } = require('../utils/legalLinks');

const MAX_ENTRIES = 2000;

function data() {
    if (!globalData.blacklist || typeof globalData.blacklist !== 'object') globalData.blacklist = {};
    if (!globalData.blacklist.users || typeof globalData.blacklist.users !== 'object') globalData.blacklist.users = {};
    if (!globalData.blacklist.guilds || typeof globalData.blacklist.guilds !== 'object') globalData.blacklist.guilds = {};
    return globalData.blacklist;
}

const isUserBlacklisted = (userId) => Boolean(userId) && userId !== OWNER_ID && Object.prototype.hasOwnProperty.call(data().users, userId);
const isGuildBlacklisted = (guildId) => Object.prototype.hasOwnProperty.call(data().guilds, guildId);

// Retourne null si c'est fait, sinon un message d'erreur.
function addUser(userId, { reason = '', by = OWNER_ID } = {}) {
    if (userId === OWNER_ID) return 'Tu ne peux pas te blacklister toi-même.';
    if (Object.keys(data().users).length >= MAX_ENTRIES && !isUserBlacklisted(userId)) return `Blacklist pleine (${MAX_ENTRIES} membres).`;
    data().users[userId] = { reason: String(reason).slice(0, 100), at: Date.now(), by };
    saveGlobalData();
    return null;
}

function removeUser(userId) {
    if (!isUserBlacklisted(userId)) return false;
    delete data().users[userId];
    saveGlobalData();
    return true;
}

function addGuild(guildId, { name = '', reason = '', by = OWNER_ID } = {}) {
    if (Object.keys(data().guilds).length >= MAX_ENTRIES && !isGuildBlacklisted(guildId)) return `Blacklist pleine (${MAX_ENTRIES} serveurs).`;
    data().guilds[guildId] = { name: String(name).slice(0, 100), reason: String(reason).slice(0, 100), at: Date.now(), by };
    saveGlobalData();
    return null;
}

function removeGuild(guildId) {
    if (!isGuildBlacklisted(guildId)) return false;
    delete data().guilds[guildId];
    saveGlobalData();
    return true;
}

// Message à la personne exclue : la raison, comment contester, et ses droits sur ses données (DSA, article 17).
function refusalText(userId) {
    const entry = data().users[userId];
    const contact = legalUrl('contact');
    return [
        'Tu n\'as plus accès aux commandes de ce bot : décision du propriétaire du bot, pour non-respect des conditions d\'utilisation.',
        `Raison : ${entry?.reason || 'non précisée'}.`,
        contact ? `Pour contester : <${contact}>` : 'Pour contester : contacte le propriétaire du bot.',
        'Tes données : `k!donnees` reste disponible.',
    ].join('\n');
}

// Listes envoyées au site (affichage dans l'onglet Bot).
function snapshot() {
    const { users, guilds } = data();
    return {
        users: Object.entries(users).slice(0, 300).map(([id, entry]) => ({ id, reason: entry.reason || '', at: entry.at || 0 })),
        guilds: Object.entries(guilds).slice(0, 300).map(([id, entry]) => ({ id, name: entry.name || '', reason: entry.reason || '', at: entry.at || 0 })),
    };
}

module.exports = { isUserBlacklisted, isGuildBlacklisted, addUser, removeUser, addGuild, removeGuild, snapshot, refusalText };
