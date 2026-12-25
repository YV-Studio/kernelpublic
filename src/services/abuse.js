'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { memberHas, hasCommandRole } = require('../utils/permissions');
const { recordCase, sendLog } = require('./modLog');
const { ignoreDeletion, peekIgnored } = require('./journal');

const EMOJI = /\p{Extended_Pictographic}|<a?:\w+:\d+>/gu;
const NOISE = /https?:\/\/\S+|<[@#:!&a-zA-Z0-9_]+[^>]*>/g;
const LABELS = { mentions: 'trop de mentions', caps: 'trop de majuscules', emojis: 'trop d\'emojis' };

// Retourne { kind } si le message dépasse une limite active, sinon null.
function detectAbuse(message, abuse) {
    const text = message.content || '';
    if (abuse.mentions.enabled) {
        const count = (message.mentions?.users?.size || 0) + (message.mentions?.roles?.size || 0);
        if (count > abuse.mentions.max) return { kind: 'mentions' };
    }
    if (abuse.caps.enabled) {
        const letters = [...text.replace(NOISE, '').matchAll(/\p{L}/gu)].map((m) => m[0]).filter((c) => c.toLowerCase() !== c.toUpperCase());
        if (letters.length >= abuse.caps.minLength) {
            const upper = letters.filter((c) => c === c.toUpperCase()).length;
            if (upper / letters.length * 100 >= abuse.caps.percent) return { kind: 'caps' };
        }
    }
    if (abuse.emojis.enabled && (text.match(EMOJI) || []).length > abuse.emojis.max) return { kind: 'emojis' };
    return null;
}

// Un log et un cas toutes les 30 s au plus par membre : un membre qui insiste ne remplit pas l'historique.
const lastLog = new Map();

// Anti-abus (Pro). Retourne le type d'abus détecté (le message est alors supprimé) ou null.
async function enforceAbuseRules(message, config, member) {
    const abuse = config.abuse;
    if (!abuse.mentions.enabled && !abuse.caps.enabled && !abuse.emojis.enabled) return null;
    if (memberHas(member, 'ManageMessages') || hasCommandRole(member, message.guild.id)) return null;

    const found = detectAbuse(message, abuse);
    if (!found) return null;

    ignoreDeletion(message.id);
    await message.delete().catch(() => {});
    const notice = await message.channel.send(`${message.author}, message supprimé : ${LABELS[found.kind]}.`).catch(() => null);
    if (notice) setTimeout(() => notice.delete().catch(() => {}), 4000);

    const key = `${message.guild.id}:${message.author.id}`;
    const now = Date.now();
    if (now - (lastLog.get(key) || 0) >= 30_000) {
        lastLog.set(key, now);
        if (lastLog.size > 1000) for (const [k, at] of lastLog) if (now - at > 60_000) lastLog.delete(k);
        const number = recordCase(message.guild.id, { type: 'automod', userId: message.author.id, moderatorId: 'AUTO', reason: `Anti-abus : ${LABELS[found.kind]}` });
        await sendLog(message.guild, new EmbedBuilder().setTitle(`Anti-abus - Cas #${number}`)
            .setDescription(`${message.author} dans ${message.channel} : ${LABELS[found.kind]}.`).setColor(COLORS.warning).setTimestamp());
    }
    return found.kind;
}

// Mention fantôme : un message qui mentionnait quelqu'un est supprimé peu après (par son auteur, pas par le bot).
async function handleGhostPing(message, config) {
    if (!message.guild || message.partial || message.author?.bot || !config.isPro || !config.abuse.ghostPing) return false;
    if (peekIgnored(message.id) || Date.now() - message.createdTimestamp > 120_000) return false;
    const targets = [...(message.mentions?.users?.values() || [])].filter((user) => user.id !== message.author.id && !user.bot);
    const roles = [...(message.mentions?.roles?.keys() || [])];
    if (!targets.length && !roles.length) return false;
    const list = [...targets.slice(0, 5).map((user) => `<@${user.id}>`), ...roles.slice(0, 3).map((id) => `<@&${id}>`)].join(', ');
    await message.channel.send({ content: `Un message de ${message.author} qui mentionnait ${list} a été supprimé peu après (mention fantôme).`, allowedMentions: { parse: [] } }).catch(() => {});
    return true;
}

module.exports = { detectAbuse, enforceAbuseRules, handleGhostPing };
