'use strict';

// Supprime des fichiers guild_data/*.json les clés des fonctionnalités retirées (mini-jeux, casino,
// monde, journal d'aventure). Une copie de chaque fichier modifié est conservée (*.pre-cleanup).
// Usage : node scripts/cleanup-legacy-data.js

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { paths } = require('../src/config');

const OBSOLETE_KEYS = ['world', 'lastRapport', 'infiniteCoinsRoleId'];

if (!fs.existsSync(paths.guildData)) {
    console.error(`Dossier introuvable : ${paths.guildData}`);
    process.exit(1);
}

let cleaned = 0;
for (const file of fs.readdirSync(paths.guildData).filter((name) => /^\d+\.json$/.test(name))) {
    const filePath = path.join(paths.guildData, file);
    const config = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const present = OBSOLETE_KEYS.filter((key) => key in config);
    if (present.length === 0) continue;

    fs.copyFileSync(filePath, `${filePath}.pre-cleanup`);
    for (const key of present) delete config[key];
    fs.writeFileSync(filePath, JSON.stringify(config, null, 2), 'utf8');
    console.log(`${file} : clés retirées -> ${present.join(', ')}`);
    cleaned++;
}
console.log(cleaned === 0 ? 'Rien à nettoyer.' : `${cleaned} fichier(s) nettoyé(s). Arrête le bot avant de lancer ce script.`);
