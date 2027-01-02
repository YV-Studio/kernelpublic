'use strict';

const crypto = require('crypto');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const client = require('../client');
const { confessions: settings } = require('../config');
const { COLORS } = require('../utils/embeds');
const logger = require('../utils/logger');
const { describeError } = require('../utils/errorCodes');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { findBannedWord, detectLink } = require('./textMatch');

const NEW_BUTTON_ID = 'btn_confession';
const LIKE_PREFIX = 'confession_like_';
const REPLY_PREFIX = 'confession_reply_';
const REPORT_MESSAGE_PREFIX = 'confession_reportmsg_';
const REPORT_PREFIX = 'confession_report_';

// Ce que le membre doit savoir : le nom n'est pas montré aux autres membres, mais le bot garde l'auteur (récompense des likes,
// signalements). Le propriétaire du serveur le voit si la confession est signalée.
const NOTICE = 'Anonyme pour les autres membres : ton nom n\'est pas affiché. Le bot garde pourtant ton identifiant avec la confession : le propriétaire du serveur peut le voir si elle est signalée.';

const randomBetween = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const describeDelay = (min, max) => `${Math.round(min / 60000)} à ${Math.round(max / 60000)} minute(s)`;

function buildConfessionRow(confId, likes) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`${LIKE_PREFIX}${confId}`).setLabel(`J'aime (${likes})`).setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`${REPORT_PREFIX}${confId}`).setLabel('Signaler').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(NEW_BUTTON_ID).setLabel('Nouvelle confession').setStyle(ButtonStyle.Primary),
    );
}

// Retourne un message d'erreur si le texte est refusé (lien, invitation, mot interdit), sinon null.
function checkText(text, config) {
    if (!text.trim()) return 'Le texte est vide.';
    const link = detectLink(text);
    if (link) return link.kind === 'invite' ? 'Les invitations Discord ne sont pas autorisées dans les confessions.' : 'Les liens ne sont pas autorisés dans les confessions.';
    if (findBannedWord(text, config.bannedWords)) return 'Ton texte contient un mot interdit sur ce serveur.';
    return null;
}

// Met un texte en attente : il sera publié après un délai aléatoire, pour qu'on ne devine pas l'auteur à l'heure de publication
// (par exemple en regardant qui vient d'être actif). Retourne null si le membre a déjà trop de textes en attente.
function enqueue(config, { kind, authorId, text, confId = null }) {
    const waiting = config.pendingConfessions.filter((item) => item.authorId === authorId).length;
    if (waiting >= settings.maxPendingPerAuthor) return null;
    const [min, max] = kind === 'reply' ? [settings.replyDelayMinMs, settings.replyDelayMaxMs] : [settings.delayMinMs, settings.delayMaxMs];
    const item = { id: crypto.randomBytes(8).toString('hex'), kind, authorId, text, confId, createdAt: Date.now(), publishAt: Date.now() + randomBetween(min, max) };
    config.pendingConfessions.push(item);
    return { item, delay: describeDelay(min, max) };
}

async function tellAuthor(authorId, text) {
    const user = await client.users.fetch(authorId).catch(() => null);
    await user?.send(text).catch(() => {});
}

async function publishConfession(guild, config, item) {
    const channel = config.confessionChannelId
        && (guild.channels.cache.get(config.confessionChannelId) || await guild.channels.fetch(config.confessionChannelId).catch(() => null));
    if (!channel) return 'Le salon de confessions n\'existe plus.';

    const confId = item.id;
    const sent = await channel.send({
        embeds: [new EmbedBuilder()
            .setTitle('Confession anonyme')
            .setDescription(item.text)
            .setColor(COLORS.blurple)
            .setFooter({ text: 'Chaque like rapporte des pièces à l\'auteur anonyme.' })
            .setTimestamp()],
        components: [buildConfessionRow(confId, 0)],
        allowedMentions: { parse: [] },
    }).catch(() => null);
    if (!sent) return 'Permission d\'envoi manquante dans le salon de confessions.';

    const thread = await sent.startThread({ name: 'Discussion anonyme', autoArchiveDuration: 1440 }).catch(() => null);
    if (thread) {
        await thread.send({
            content: 'Clique sur le bouton ci-dessous pour réagir à cette confession **anonymement**.',
            components: [new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(`${REPLY_PREFIX}${confId}`).setLabel('Écrire anonymement').setStyle(ButtonStyle.Secondary),
            )],
        }).catch(() => {});
    }

    config.confessions[confId] = {
        authorId: item.authorId, content: item.text, createdAt: item.createdAt, messageId: sent.id, channelId: channel.id,
        threadId: thread ? thread.id : null, likes: [], anonMap: {}, anonCounter: 0, anonMessages: {},
    };
    return null;
}

async function publishReply(guild, config, item) {
    const data = config.confessions[item.confId];
    if (!data || !data.threadId) return 'Le fil de discussion n\'est plus disponible.';
    const thread = await guild.channels.fetch(data.threadId).catch(() => null);
    if (!thread) return 'Le fil de discussion est introuvable (a-t-il été supprimé ?).';

    if (!data.anonMap[item.authorId]) {
        data.anonCounter += 1;
        data.anonMap[item.authorId] = data.anonCounter;
    }
    const number = data.anonMap[item.authorId];
    const reply = await thread.send({ content: `**Anonyme #${number}** : ${item.text}`, allowedMentions: { parse: [] } }).catch(() => null);
    if (!reply) return 'Permission d\'envoi manquante dans le fil.';

    data.anonMessages[reply.id] = { authorId: item.authorId, content: item.text, createdAt: item.createdAt, anonNum: number };
    await reply.edit({ components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`${REPORT_MESSAGE_PREFIX}${item.confId}_${reply.id}`).setLabel('Signaler ce message').setStyle(ButtonStyle.Danger),
    )] }).catch(() => {});
    return null;
}

// Tâche périodique : publie les confessions et réponses dont le délai est écoulé.
async function publishDueConfessions() {
    const now = Date.now();
    for (const guild of client.guilds.cache.values()) {
        const config = getGuildConfig(guild.id);
        if (config.pendingConfessions.length === 0) continue;
        const due = config.pendingConfessions.filter((item) => item.publishAt <= now);
        if (due.length === 0) continue;
        config.pendingConfessions = config.pendingConfessions.filter((item) => item.publishAt > now);
        saveGuildConfig(guild.id);

        for (const item of due) {
            let problem;
            try {
                problem = item.kind === 'reply' ? await publishReply(guild, config, item) : await publishConfession(guild, config, item);
            } catch (error) {
                logger.warn('confession', `Publication impossible (${guild.name})`, error);
                problem = describeError(error);
            }
            if (problem) await tellAuthor(item.authorId, `Ton ${item.kind === 'reply' ? 'message' : 'texte'} n'a pas pu être publié sur **${guild.name}** : ${problem}`);
            saveGuildConfig(guild.id);
        }
    }
}

module.exports = { NOTICE, NEW_BUTTON_ID, LIKE_PREFIX, REPLY_PREFIX, REPORT_PREFIX, REPORT_MESSAGE_PREFIX, buildConfessionRow, checkText, enqueue, publishDueConfessions, publishConfession, publishReply };
