'use strict';

// Préfixe des commandes, propre à chaque serveur (k!prefixe). Le préfixe par défaut est celui de config.PREFIX.
//
// Tous les textes du bot citent les commandes avec le préfixe par défaut (par exemple `k!help`). Au moment
// d'envoyer un message sur un serveur qui a choisi un autre préfixe, ces citations sont réécrites :
// "k!help" devient "?help". Seules les citations "préfixe collé à un nom de commande" sont touchées.

const { EmbedBuilder } = require('discord.js');
const { PREFIX } = require('../config');
const { getGuildConfig } = require('../storage/guildConfig');

const MAX_LENGTH = 5;
const FORBIDDEN_CHARACTERS = /[\s`\\<>@#*_~|]/u;
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const DEFAULT_REFERENCE = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(PREFIX)}(?=\\p{L})`, 'gu');

// Préfixe en vigueur sur un serveur.
function getPrefix(guildId) {
    const value = guildId ? getGuildConfig(guildId).prefix : null;
    return typeof value === 'string' && value ? value : PREFIX;
}

// Retourne un message d'erreur si le préfixe est refusé, sinon null.
function validatePrefix(value) {
    const length = [...value].length;
    if (length < 1 || length > MAX_LENGTH) return `Le préfixe doit faire entre 1 et ${MAX_LENGTH} caractères.`;
    if (FORBIDDEN_CHARACTERS.test(value)) return 'Le préfixe ne peut contenir ni espace ni aucun de ces caractères : ` \\ < > @ # * _ ~ |';
    // Un préfixe qui finit par une lettre ("ab") ferait prendre de simples mots pour des commandes.
    if (/[\p{L}\p{N}]$/u.test(value)) return 'Le préfixe doit se terminer par un symbole (exemples : `k!`, `?`, `.`, `$`), sinon des mots normaux pourraient être pris pour des commandes.';
    return null;
}

// Retire un préfixe (celui du serveur ou celui par défaut) au début d'un texte, sans tenir compte des majuscules.
function stripPrefix(text, prefix) {
    const lower = text.toLowerCase();
    for (const candidate of [prefix, PREFIX]) {
        if (lower.startsWith(candidate.toLowerCase())) return text.slice(candidate.length);
    }
    return text;
}

function localizeText(text, prefix) {
    if (prefix === PREFIX || typeof text !== 'string') return text;
    return text.replace(DEFAULT_REFERENCE, () => prefix);
}

function localizeEmbed(embed, prefix) {
    const source = embed?.data ?? embed;
    if (!source || typeof source !== 'object') return embed;

    const data = structuredClone(source);
    if (data.title) data.title = localizeText(data.title, prefix);
    if (data.description) data.description = localizeText(data.description, prefix);
    if (data.footer?.text) data.footer.text = localizeText(data.footer.text, prefix);
    if (data.author?.name) data.author.name = localizeText(data.author.name, prefix);
    for (const field of data.fields || []) {
        field.name = localizeText(field.name, prefix);
        field.value = localizeText(field.value, prefix);
    }
    return embed?.data ? new EmbedBuilder(data) : data;
}

// Réécrit les citations de commandes d'un message (texte brut ou { content, embeds }).
function localizePayload(payload, prefix) {
    if (prefix === PREFIX || payload === null || payload === undefined) return payload;
    if (typeof payload === 'string') return localizeText(payload, prefix);

    const result = { ...payload };
    if (typeof result.content === 'string') result.content = localizeText(result.content, prefix);
    if (Array.isArray(result.embeds)) result.embeds = result.embeds.map((embed) => localizeEmbed(embed, prefix));
    return result;
}

// Les interactions (boutons, menus) répondent avec les mêmes textes : on adapte leurs réponses au préfixe du serveur.
function localizeInteraction(interaction) {
    const prefix = getPrefix(interaction.guildId);
    if (prefix === PREFIX) return interaction;
    for (const method of ['reply', 'update', 'followUp', 'editReply']) {
        const original = interaction[method];
        if (typeof original === 'function') {
            interaction[method] = (payload, ...rest) => original.call(interaction, localizePayload(payload, prefix), ...rest);
        }
    }
    return interaction;
}

module.exports = { MAX_LENGTH, getPrefix, validatePrefix, stripPrefix, localizeText, localizePayload, localizeInteraction };
