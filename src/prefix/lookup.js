'use strict';

const { ApplicationCommandOptionType: Type } = require('discord.js');
const { commandDefinitions } = require('../commands/registry');

const definitions = new Map(commandDefinitions.map((definition) => [definition.name, definition]));

// Une sous-commande s'écrit seule (k!ban, k!fermer) si son nom n'existe qu'une fois. Les noms partagés (voir, activer,
// ajouter...) gardent le mot du groupe : sinon le bot ne saurait pas lequel choisir. La forme longue marche toujours.
const owners = new Map(); // nom de sous-commande -> commandes qui l'ont
for (const definition of commandDefinitions) {
    for (const option of definition.options || []) {
        if (option.type === Type.Subcommand) owners.set(option.name, [...(owners.get(option.name) || []), definition]);
    }
}
const shortcuts = new Map([...owners].filter(([name, list]) => list.length === 1 && !definitions.has(name)).map(([name, [definition]]) => [name, definition]));

// Retourne { definition, subcommand, shortcut } ou null si le nom ne correspond à aucune commande.
function lookupCommand(rawName) {
    const name = String(rawName || '').toLowerCase();
    if (definitions.has(name)) return { definition: definitions.get(name), subcommand: null, shortcut: false };
    if (shortcuts.has(name)) return { definition: shortcuts.get(name), subcommand: name, shortcut: true };
    return null;
}

module.exports = { definitions, shortcuts, lookupCommand };
