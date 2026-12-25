'use strict';

const fs = require('fs');
const path = require('path');
const { paths } = require('../config');
const logger = require('../utils/logger');
const { writeFileAtomic } = require('./atomicFile');
const { decodeText } = require('./encryption');

fs.mkdirSync(paths.depopBackups, { recursive: true });

// Sauvegarde des permissions d'un salon avant un !depop, pour pouvoir les restaurer à l'identique
// (y compris après un redémarrage). Nom du fichier : <idSalon>_<nom nettoyé>.json
function backupPath(channel) {
    const safeName = channel.name.replace(/[^a-zA-Z0-9-_]/g, '').slice(0, 50) || 'salon';
    return path.join(paths.depopBackups, `${channel.id}_${safeName}.json`);
}

// Retrouve la sauvegarde d'un salon même si son nom a changé depuis (recherche par préfixe d'ID).
function findBackupFile(channelId) {
    try {
        const file = fs.readdirSync(paths.depopBackups).find((name) => name.startsWith(`${channelId}_`));
        return file ? path.join(paths.depopBackups, file) : null;
    } catch (error) {
        logger.error('depop', 'Lecture du dossier de sauvegardes impossible', error);
        return null;
    }
}

function serializeOverwrites(channel) {
    return channel.permissionOverwrites.cache.map((overwrite) => ({
        id: overwrite.id,
        type: overwrite.type,
        allow: overwrite.allow.bitfield.toString(),
        deny: overwrite.deny.bitfield.toString(),
    }));
}

function deserializeOverwrites(overwrites) {
    return overwrites.map((overwrite) => ({
        id: overwrite.id,
        type: overwrite.type,
        allow: BigInt(overwrite.allow),
        deny: BigInt(overwrite.deny),
    }));
}

function saveBackup(channel) {
    try {
        writeFileAtomic(backupPath(channel), JSON.stringify({
            channelId: channel.id,
            channelName: channel.name,
            savedAt: new Date().toISOString(),
            overwrites: serializeOverwrites(channel),
        }, null, 2));
        return true;
    } catch (error) {
        logger.error('depop', 'Sauvegarde des permissions impossible', error);
        return false;
    }
}

function loadBackup(channelId) {
    const filePath = findBackupFile(channelId);
    if (!filePath) return null;
    try {
        return { path: filePath, overwrites: deserializeOverwrites(JSON.parse(decodeText(fs.readFileSync(filePath, 'utf8'))).overwrites) };
    } catch (error) {
        logger.error('depop', 'Lecture de la sauvegarde impossible', error);
        return null;
    }
}

function deleteBackup(channelId) {
    const filePath = findBackupFile(channelId);
    if (!filePath) return;
    try {
        fs.unlinkSync(filePath);
    } catch (error) {
        logger.warn('depop', 'Suppression de la sauvegarde impossible', error);
    }
}

// Supprime les sauvegardes des salons qui n'existent plus et qui sont plus vieilles que maxAgeMs.
function purgeOrphanBackups(channelExists, maxAgeMs, now = Date.now()) {
    let removed = 0;
    for (const name of fs.readdirSync(paths.depopBackups)) {
        const channelId = /^(\d{17,20})_.*\.json$/.exec(name)?.[1];
        if (!channelId || channelExists(channelId)) continue;
        const filePath = path.join(paths.depopBackups, name);
        if (now - fs.statSync(filePath).mtimeMs <= maxAgeMs) continue;
        fs.rmSync(filePath, { force: true });
        removed++;
    }
    return removed;
}

module.exports = { purgeOrphanBackups, findBackupFile, saveBackup, loadBackup, deleteBackup };
