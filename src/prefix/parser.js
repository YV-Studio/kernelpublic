'use strict';

// Lecture des arguments d'une commande écrite dans un message, à partir des définitions du registre.
//
// Règles (identiques pour toutes les commandes) :
//   1. Les options sont lues dans l'ordre du registre. Les mentions (@membre, #salon, @role) et les
//      identifiants numériques sont acceptés.
//   2. Un texte contenant des espaces se met entre guillemets, sauf le dernier texte libre de la commande,
//      qui prend automatiquement tout le reste du message (sauts de ligne compris).
//   3. Toute option peut aussi s'écrire nom:valeur, à n'importe quelle place (ex. duree:30).
//      Les options marquées namedOnly ne s'écrivent que de cette façon.
//   4. Une option facultative dont le type ne correspond pas à l'argument courant est simplement ignorée.

const { ApplicationCommandOptionType: Type } = require('discord.js');

class UsageError extends Error {
    constructor(message, { subcommand = null } = {}) {
        super(message);
        this.name = 'UsageError';
        this.subcommand = subcommand;
    }
}

const QUOTE_PAIRS = new Map([['"', '"'], ['\u201C', '\u201D'], ['\u00AB', '\u00BB']]);
const NAMED_TOKEN = /^([\p{L}\p{N}_-]+):([\s\S]+)$/u;
const SNOWFLAKE = /^\d{17,20}$/;
const TRUE_WORDS = new Set(['oui', 'o', 'yes', 'y', 'true', 'vrai', 'on', '1', 'activer', 'active']);
const FALSE_WORDS = new Set(['non', 'n', 'no', 'false', 'faux', 'off', '0', 'desactiver', 'desactive']);

const normalizeKey = (name) => name.toLowerCase().replace(/[-_]/g, '');

// Découpe un texte en mots. Un guillemet ouvrant en début de mot (ou juste après ':') regroupe
// tout ce qui suit jusqu'au guillemet fermant. Chaque mot garde sa position dans le texte d'origine.
function tokenize(input) {
    const tokens = [];
    let i = 0;
    while (i < input.length) {
        while (i < input.length && /\s/.test(input[i])) i++;
        if (i >= input.length) break;

        const start = i;
        let value = '';
        let closing = null;
        let quoted = false;
        while (i < input.length) {
            const char = input[i];
            if (closing) {
                i++;
                if (char === closing) closing = null;
                else value += char;
                continue;
            }
            if (/\s/.test(char)) break;
            if (QUOTE_PAIRS.has(char) && (i === start || input[i - 1] === ':')) {
                const close = QUOTE_PAIRS.get(char);
                if (input.indexOf(close, i + 1) !== -1) {
                    closing = close;
                    if (i === start) quoted = true;
                    i++;
                    continue;
                }
            }
            value += char;
            i++;
        }
        tokens.push({ value, start, end: i, quoted, index: tokens.length });
    }
    return tokens;
}

const isFreeString = (option) => option.type === Type.String && !option.choices && !option.single;

// Texte libre : reprend le texte d'origine (espaces et sauts de ligne conservés) pour les mots restants.
function joinRaw(input, tokens) {
    if (tokens.length === 1 && tokens[0].quoted) return tokens[0].value;
    let text = '';
    tokens.forEach((token, position) => {
        if (position > 0) {
            const previous = tokens[position - 1];
            text += token.index === previous.index + 1 ? input.slice(previous.end, token.start) : ' ';
        }
        text += input.slice(token.start, token.end);
    });
    return text;
}

const describeType = (option) => ({
    [Type.User]: 'une mention de membre ou un identifiant',
    [Type.Role]: 'une mention de rôle ou un identifiant',
    [Type.Channel]: 'une mention de salon ou un identifiant',
    [Type.Integer]: 'un nombre entier',
    [Type.Number]: 'un nombre',
    [Type.Boolean]: 'oui ou non',
}[option.type] || 'un texte');

// Tente d'interpréter un mot pour une option. Retourne { ok: true, value } ou { ok: false }.
function matchToken(option, text) {
    switch (option.type) {
    case Type.String: {
        if (!option.choices) return { ok: true, value: text };
        const wanted = text.toLowerCase();
        const choice = option.choices.find((entry) => String(entry.value).toLowerCase() === wanted || entry.name.toLowerCase() === wanted);
        return choice ? { ok: true, value: choice.value } : { ok: false };
    }
    case Type.Integer:
        return /^[+-]?\d+$/.test(text) ? { ok: true, value: Number(text) } : { ok: false };
    case Type.Number:
        return /^[+-]?\d+([.,]\d+)?$/.test(text) ? { ok: true, value: Number(text.replace(',', '.')) } : { ok: false };
    case Type.Boolean: {
        const word = text.toLowerCase();
        if (TRUE_WORDS.has(word)) return { ok: true, value: true };
        if (FALSE_WORDS.has(word)) return { ok: true, value: false };
        return { ok: false };
    }
    case Type.User: {
        const match = /^<@!?(\d{17,20})>$/.exec(text) || (SNOWFLAKE.test(text) && [null, text]);
        return match ? { ok: true, value: { id: match[1] } } : { ok: false };
    }
    case Type.Role: {
        const match = /^<@&(\d{17,20})>$/.exec(text) || (SNOWFLAKE.test(text) && [null, text]);
        return match ? { ok: true, value: { id: match[1] } } : { ok: false };
    }
    case Type.Channel: {
        const match = /^<#(\d{17,20})>$/.exec(text) || (SNOWFLAKE.test(text) && [null, text]);
        return match ? { ok: true, value: { id: match[1] } } : { ok: false };
    }
    default:
        return { ok: false };
    }
}

// Contrôles de taille et de bornes, communs à toutes les options.
function validate(option, value) {
    if (typeof value === 'string') {
        if (option.maxLength && value.length > option.maxLength) {
            throw new UsageError(`\`${option.name}\` est trop long : ${option.maxLength} caractères maximum (${value.length} reçus).`);
        }
        if (option.minLength && value.length < option.minLength) {
            throw new UsageError(`\`${option.name}\` est trop court : ${option.minLength} caractères minimum.`);
        }
    }
    if (typeof value === 'number') {
        if (option.minValue !== undefined && value < option.minValue) {
            throw new UsageError(`\`${option.name}\` doit être supérieur ou égal à ${option.minValue}.`);
        }
        if (option.maxValue !== undefined && value > option.maxValue) {
            throw new UsageError(`\`${option.name}\` doit être inférieur ou égal à ${option.maxValue}.`);
        }
    }
    return value;
}

function invalidValue(option, text) {
    if (option.choices) {
        const list = option.choices.map((choice) => `\`${choice.value}\``).join(', ');
        return new UsageError(`Valeur invalide pour \`${option.name}\` : \`${text}\`. Choix possibles : ${list}.`);
    }
    return new UsageError(`Valeur invalide pour \`${option.name}\` : \`${text}\` (${describeType(option)} attendu).`);
}

// Lit les arguments d'une commande (ou d'une sous-commande) feuille.
// Retourne une Map nom -> valeur brute (mentions non résolues : { id }, pièces jointes : Attachment).
function parseOptions(options, input, attachments = []) {
    const values = new Map();
    const tokens = tokenize(input);
    const byKey = new Map(options.map((option) => [normalizeKey(option.name), option]));

    // 1. Options nommées (nom:valeur), retirées de la liste des mots.
    const positional = [];
    for (const token of tokens) {
        const match = !token.quoted && NAMED_TOKEN.exec(token.value);
        const option = match && byKey.get(normalizeKey(match[1]));
        if (option && option.type !== Type.Attachment && !values.has(option.name)) {
            const parsed = matchToken(option, match[2]);
            if (!parsed.ok) throw invalidValue(option, match[2]);
            values.set(option.name, validate(option, parsed.value));
            continue;
        }
        positional.push(token);
    }

    // 2. Options positionnelles, dans l'ordre du registre.
    const slots = options.filter((option) => !option.namedOnly);
    const files = [...attachments];
    let cursor = 0;
    slots.forEach((option, position) => {
        if (values.has(option.name)) return;

        if (option.type === Type.Attachment) {
            const file = files.shift();
            if (file) values.set(option.name, file);
            else if (option.required) throw new UsageError(`Il manque un fichier joint au message (\`${option.name}\`).`);
            return;
        }

        const token = positional[cursor];
        if (!token) {
            if (option.required) throw new UsageError(`Il manque l'argument \`${option.name}\`.`);
            return;
        }

        const laterOptions = slots.slice(position + 1).filter((other) => !values.has(other.name) && other.type !== Type.Attachment);
        if (isFreeString(option) && !laterOptions.some(isFreeString)) {
            const rest = positional.slice(cursor);
            values.set(option.name, validate(option, joinRaw(input, rest)));
            cursor = positional.length;
            return;
        }

        const parsed = matchToken(option, token.value);
        if (parsed.ok) {
            values.set(option.name, validate(option, parsed.value));
            cursor++;
        } else if (option.required) {
            throw invalidValue(option, token.value);
        }
    });

    if (cursor < positional.length) {
        const extra = positional[cursor].value;
        const hint = slots.some((option) => option.type === Type.String && !option.choices)
            ? ' Si un texte contient des espaces, entoure-le de guillemets.'
            : '';
        throw new UsageError(`Argument inattendu : \`${extra}\`.${hint}`);
    }
    return values;
}

// Lit une invocation complète : sous-commande éventuelle puis arguments.
// `forcedSubcommand` sert aux raccourcis (!ban = !moderation ban).
function parseInvocation(definition, tail, { forcedSubcommand = null, attachments = [] } = {}) {
    const options = definition.options || [];
    const subcommands = options.filter((option) => option.type === Type.Subcommand);
    if (subcommands.length === 0) {
        return { subcommand: null, leaf: options, values: parseOptions(options, tail, attachments) };
    }

    let name = forcedSubcommand;
    let rest = tail;
    if (!name) {
        const tokens = tokenize(tail);
        name = tokens[0]?.value.toLowerCase();
        rest = tokens[0] ? tail.slice(tokens[0].end) : '';
    }
    const subcommand = subcommands.find((entry) => entry.name === name);
    if (!subcommand) {
        const list = subcommands.map((entry) => `\`${entry.name}\``).join(', ');
        throw new UsageError(name
            ? `Sous-commande inconnue : \`${name}\`. Sous-commandes : ${list}.`
            : `Il manque la sous-commande. Sous-commandes : ${list}.`);
    }

    try {
        const leaf = subcommand.options || [];
        return { subcommand: subcommand.name, leaf, values: parseOptions(leaf, rest, attachments) };
    } catch (error) {
        if (error instanceof UsageError) error.subcommand = subcommand.name;
        throw error;
    }
}

module.exports = { UsageError, tokenize, parseOptions, parseInvocation, isFreeString, matchToken };
