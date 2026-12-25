'use strict';

const crypto = require('crypto');
const { WebhookClient } = require('discord.js');
const { globalData, saveGlobalData } = require('../storage/globalData');
const logger = require('../utils/logger');

const { isUserBlacklisted } = require('./blacklist');

const UNKNOWN_WEBHOOK = 10015;
const INVALID_FORM_BODY = 50035;
const MAX_ATTACHMENTS = 10;

const webhookClients = new Map(); // webhookId -> WebhookClient

function getWebhookClient(entry) {
    let webhook = webhookClients.get(entry.webhookId);
    if (!webhook) {
        webhook = new WebhookClient({ id: entry.webhookId, token: entry.webhookToken });
        webhookClients.set(entry.webhookId, webhook);
    }
    return webhook;
}

function forgetWebhookClient(entry) {
    webhookClients.get(entry.webhookId)?.destroy();
    webhookClients.delete(entry.webhookId);
}

function generateFrequencyCode() {
    let code;
    do {
        code = crypto.randomBytes(5).toString('hex');
    } while (globalData.interserveurs[code]);
    return code;
}

function findFrequencyByChannel(channelId) {
    for (const [code, frequency] of Object.entries(globalData.interserveurs)) {
        const entry = frequency.channels.find((channel) => channel.channelId === channelId);
        if (entry) return { code, frequency, entry };
    }
    return null;
}

async function deleteWebhook(entry) {
    await getWebhookClient(entry).delete().catch(() => {});
    forgetWebhookClient(entry);
}

// Discord refuse un nom de webhook qui contient "discord" ou "clyde" (n'importe où, majuscules comprises) : le message d'un
// membre dont le pseudo (ou le nom du serveur) contient ce mot n'était jamais relayé. On remplace une lettre par un chiffre.
function webhookUsername(author, guildName) {
    const swap = (match) => `${match[0]}1${match.slice(2)}`;
    const cleaned = `${author} - ${guildName}`
        .replace(/[\p{Cc}\u200b-\u200f\u2060\ufeff]/gu, '')
        .replace(/discord/gi, swap)
        .replace(/clyde/gi, swap)
        .trim().slice(0, 80).trim();
    return cleaned.length >= 2 ? cleaned : 'Membre';
}

async function relayTo(target, message, frequency) {
    const payload = {
        content: message.content ? message.content.slice(0, 2000) : undefined,
        username: webhookUsername(message.author.username, message.guild.name),
        avatarURL: message.author.displayAvatarURL(),
        files: [...message.attachments.values()].slice(0, MAX_ATTACHMENTS).map((attachment) => attachment.url),
        allowedMentions: { parse: [] },
    };
    try {
        try {
            await getWebhookClient(target).send(payload);
        } catch (error) {
            // Nom refusé malgré tout (autre règle de Discord) : on réessaie une fois avec un nom neutre plutôt que de perdre le message.
            if (error.code !== INVALID_FORM_BODY || !/username/i.test(String(error.message))) throw error;
            await getWebhookClient(target).send({ ...payload, username: 'Membre' });
        }
    } catch (error) {
        if (error.code === UNKNOWN_WEBHOOK) {
            // Webhook supprimé : le salon est retiré automatiquement de la fréquence.
            frequency.channels = frequency.channels.filter((channel) => channel.channelId !== target.channelId);
            forgetWebhookClient(target);
            saveGlobalData();
            logger.warn('interserveur', `Webhook supprimé pour le salon ${target.channelId}, salon retiré de la fréquence`);
        } else {
            logger.warn('interserveur', `Relais vers ${target.channelId} impossible`, error);
        }
    }
}

// Relaie un message vers tous les autres salons de sa fréquence (envois en parallèle).
async function relayMessage(message) {
    if (isUserBlacklisted(message.author?.id)) return; // blacklisté par le propriétaire du bot : ses messages ne sont plus relayés
    const link = findFrequencyByChannel(message.channel.id);
    if (!link || (!message.content && message.attachments.size === 0)) return;

    const targets = link.frequency.channels.filter((channel) => channel.channelId !== message.channel.id);
    await Promise.allSettled(targets.map((target) => relayTo(target, message, link.frequency)));
}

module.exports = { generateFrequencyCode, findFrequencyByChannel, deleteWebhook, relayMessage, webhookUsername };
