'use strict';

const { ApplicationCommandOptionType: Type } = require('discord.js');
const { commandDefinitions } = require('../commands/registry');

const definitions = new Map(commandDefinitions.map((definition) => [definition.name, definition]));

// Chaque sous-commande de !moderation s'écrit seule (!ban). L'ancienne forme (!moderation ban) marche encore,
// sauf si une autre commande porte déjà ce nom.
const SHORTCUT_PARENT = 'moderation';
const shortcuts = new Map();
for (const option of definitions.get(SHORTCUT_PARENT)?.options || []) {
    if (option.type === Type.Subcommand && !definitions.has(option.name)) shortcuts.set(option.name, option.name);
}

// Retourne { definition, subcommand, shortcut } ou null si le nom ne correspond à aucune commande.
function lookupCommand(rawName) {
    const name = String(rawName || '').toLowerCase();
    if (definitions.has(name)) return { definition: definitions.get(name), subcommand: null, shortcut: false };
    if (shortcuts.has(name)) return { definition: definitions.get(SHORTCUT_PARENT), subcommand: shortcuts.get(name), shortcut: true };
    return null;
}

const getShortcut = (subcommandName) => (shortcuts.has(subcommandName) ? subcommandName : null);

module.exports = { definitions, shortcuts, lookupCommand, getShortcut, SHORTCUT_PARENT };
