'use strict';

const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');
const { commandDefinitions } = require('./registry');

const NON_COMMAND_FILES = new Set(['index.js', 'registry.js', 'meta.js']);

// Charge tous les fichiers de commandes du dossier et vérifie leur cohérence avec le registre.
function loadCommands() {
    const commands = new Map();

    for (const file of fs.readdirSync(__dirname)) {
        if (!file.endsWith('.js') || NON_COMMAND_FILES.has(file)) continue;
        const command = require(path.join(__dirname, file));
        if (!command || typeof command.name !== 'string' || typeof command.execute !== 'function') {
            logger.error('commands', `Le fichier ${file} n'exporte pas { name, execute }`);
            continue;
        }
        commands.set(command.name, command);
    }

    const declared = new Set(commandDefinitions.map((command) => command.name));
    for (const name of declared) {
        if (!commands.has(name)) logger.error('commands', `La commande ${name} est déclarée mais n'a aucun gestionnaire`);
    }
    for (const name of commands.keys()) {
        if (!declared.has(name)) logger.warn('commands', `Le gestionnaire "${name}" n'est pas déclaré dans le registre`);
    }
    return commands;
}

module.exports = { loadCommands };
