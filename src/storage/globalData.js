'use strict';

const fs = require('fs');
const path = require('path');
const { paths } = require('../config');
const logger = require('../utils/logger');
const { writeFileAtomic, readJsonSafe } = require('./atomicFile');

fs.mkdirSync(path.dirname(paths.globalData), { recursive: true });

// Données qui relient plusieurs serveurs entre eux (fréquences interserveur).
// Forme : interserveurs[code] = { name, ownerId, locked, createdAt, channels: [{ guildId, guildName,
// channelId, webhookId, webhookToken, linkedBy, linkedAt }] }
const globalData = readJsonSafe(paths.globalData, () => ({ interserveurs: {} }), (error, quarantinePath) => {
    logger.error('storage', `global_data.json illisible, mis de côté dans ${path.basename(quarantinePath)}`, error);
});
if (!globalData.interserveurs || typeof globalData.interserveurs !== 'object') globalData.interserveurs = {};

let saveTimer = null;

function persist() {
    try {
        writeFileAtomic(paths.globalData, JSON.stringify(globalData, null, 2));
    } catch (error) {
        logger.error('storage', 'Sauvegarde de global_data.json impossible', error);
    }
}

function saveGlobalData() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        persist();
    }, 500);
}

function flushGlobalData() {
    if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
        persist();
    }
}

module.exports = { globalData, saveGlobalData, flushGlobalData };
