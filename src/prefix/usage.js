'use strict';

const { ApplicationCommandOptionType: Type } = require('discord.js');
const { PREFIX } = require('../config');
const { isFreeString } = require('./parser');
const { SHORTCUT_PARENT, getShortcut } = require('./lookup');

// Texte d'un argument dans une ligne de syntaxe : <obligatoire> ou [facultatif].
function formatOption(option, isGreedy) {
    let label;
    switch (option.type) {
    case Type.User: label = `@${option.name}`; break;
    case Type.Role: label = `@${option.name}`; break;
    case Type.Channel: label = `#${option.name}`; break;
    case Type.Boolean: label = 'oui|non'; break;
    case Type.Attachment: label = `${option.name} (fichier joint)`; break;
    case Type.String:
        if (option.choices) label = option.choices.map((choice) => choice.value).join('|');
        else if (isGreedy) label = `${option.name}...`;
        else if (option.single) label = option.name;
        else label = `"${option.name}"`;
        break;
    default: label = option.name;
    }
    if (option.namedOnly) return `[${option.name}:valeur]`;
    return option.required ? `<${label}>` : `[${label}]`;
}

// Syntaxe des arguments d'une commande feuille, dans l'ordre où ils s'écrivent.
function formatArguments(options = []) {
    const slots = options.filter((option) => !option.namedOnly);
    const greedy = [...slots].reverse().find((option) => isFreeString(option));
    const parts = slots.map((option) => formatOption(option, option === greedy));
    for (const option of options.filter((entry) => entry.namedOnly)) parts.push(formatOption(option, false));
    return parts.join(' ');
}

// Ligne de syntaxe complète, ex. : !mute <@membre> <minutes> [raison...]
function formatUsage(definition, subcommandName = null) {
    const subcommands = (definition.options || []).filter((option) => option.type === Type.Subcommand);
    if (subcommands.length === 0) return `${PREFIX}${definition.name} ${formatArguments(definition.options)}`.trim();
    if (!subcommandName) return `${PREFIX}${definition.name} <${subcommands.map((entry) => entry.name).join('|')}>`;
    const subcommand = subcommands.find((entry) => entry.name === subcommandName);
    const name = definition.name === SHORTCUT_PARENT && getShortcut(subcommandName) || `${definition.name} ${subcommandName}`;
    return `${PREFIX}${name} ${formatArguments(subcommand?.options)}`.trim();
}

module.exports = { formatUsage, formatArguments };
