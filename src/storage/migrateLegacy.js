'use strict';

// Tout ce qu'il faut garder lors d'une mise à jour vit dans le dossier "agarder" (.env, guild_data/, depop_backups/,
// global_data.json). Les anciennes versions rangeaient ces fichiers à la racine du projet : au premier démarrage,
// on les déplace dans "agarder". Rien n'est supprimé ni écrasé : si les deux emplacements contiennent des données,
// on ne touche à rien et on prévient.

const fs = require('fs');
const path = require('path');

const isEmptyDir = (target) => {
    try {
        return fs.statSync(target).isDirectory() && fs.readdirSync(target).length === 0;
    } catch {
        return false;
    }
};

function move(from, to) {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    try {
        fs.renameSync(from, to);
    } catch (error) {
        if (error.code !== 'EXDEV') throw error;
        // Autre disque : copie complète, puis suppression de l'original seulement si la copie a réussi.
        fs.cpSync(from, to, { recursive: true });
        fs.rmSync(from, { recursive: true, force: true });
    }
}

// Retourne la liste des éléments déplacés (ou copiés, pour le .env).
function migrateLegacyData({ rootDir, dataDir, log = {} }) {
    const info = log.info || (() => {});
    const warn = log.warn || (() => {});
    if (path.resolve(rootDir) === path.resolve(dataDir)) return [];

    const names = ['guild_data', 'depop_backups'];
    // global_data.json et ses copies de sécurité (global_data.json.bak, .corrupt-...).
    for (const entry of fs.readdirSync(rootDir)) {
        if (entry === 'global_data.json' || entry.startsWith('global_data.json.')) names.push(entry);
    }

    const done = [];
    for (const name of names) {
        const from = path.join(rootDir, name);
        const to = path.join(dataDir, name);
        if (!fs.existsSync(from)) continue;
        if (isEmptyDir(from)) {
            fs.rmdirSync(from);
            continue;
        }
        if (fs.existsSync(to)) {
            if (isEmptyDir(to)) {
                fs.rmdirSync(to);
            } else {
                warn(`"${name}" existe à la racine ET dans agarder : je ne touche à rien. Garde celui de agarder et supprime l'autre à la main si tu es sûr de toi.`);
                continue;
            }
        }
        move(from, to);
        done.push(name);
        info(`"${name}" déplacé dans agarder.`);
    }

    // Le .env est copié (pas déplacé) : l'ancien reste en place tant que tu ne le supprimes pas.
    const envFrom = path.join(rootDir, '.env');
    const envTo = path.join(dataDir, '.env');
    if (fs.existsSync(envFrom) && !fs.existsSync(envTo)) {
        fs.mkdirSync(dataDir, { recursive: true });
        fs.copyFileSync(envFrom, envTo);
        done.push('.env');
        info('".env" copié dans agarder : tu peux maintenant supprimer celui de la racine.');
    }
    return done;
}

module.exports = { migrateLegacyData };
