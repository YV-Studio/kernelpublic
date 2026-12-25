'use strict';

const { EmbedBuilder } = require('discord.js');
const { limits } = require('../config');
const { COLORS } = require('../utils/embeds');
const { memberHas, hasCommandRole } = require('../utils/permissions');
const { recordCase, sendLog, markBotAction } = require('./modLog');
const { findBannedWord, detectLink } = require('./textMatch');
const { ignoreDeletion } = require('./journal');

// Salons autorisés : le salon lui-même, sa catégorie, et pour un fil de discussion
// le salon parent puis la catégorie de celui-ci.
function collectChannelIds(channel) {
    const ids = [channel.id];
    if (channel.parentId) {
        ids.push(channel.parentId);
        const parent = channel.guild.channels.cache.get(channel.parentId);
        if (parent?.parentId) ids.push(parent.parentId);
    }
    return ids;
}

function isLinkAllowed(message, config, member) {
    const channelAllowed = collectChannelIds(message.channel).some((id) => config.linkWhitelist.includes(id));
    const roleAllowed = config.linkWhitelistRoles.some((roleId) => member.roles.cache.has(roleId));
    return channelAllowed || roleAllowed;
}

// Un message supprimé = un log, mais pas plus d'un toutes les 30 s par membre (sinon un flood de liens remplit le salon de logs).
const lastLogAt = new Map();
async function logViolation(message, violation, detail) {
    const key = `${message.guild.id}:${message.author.id}`;
    const now = Date.now();
    if (now - (lastLogAt.get(key) || 0) < 30_000) return;
    lastLogAt.set(key, now);
    if (lastLogAt.size > 1000) for (const [k, at] of lastLogAt) if (now - at > 60_000) lastLogAt.delete(k);
    const title = { link: 'Lien supprimé', invite: 'Invitation Discord supprimée', word: 'Mot interdit supprimé' }[violation];
    await sendLog(message.guild, new EmbedBuilder()
        .setTitle(title)
        .setColor(COLORS.warning)
        .setDescription(`Message de ${message.author} dans ${message.channel}${detail ? ` (${detail})` : ''} :\n>>> ${message.content.slice(0, 300)}`)
        .setTimestamp());
}

// Modération de base (gratuite) : liens, invitations Discord et mots bannis.
// Retourne 'link', 'invite', 'word' ou null. Le message est supprimé si une infraction est détectée.
async function enforceBasicRules(message, config, member) {
    if (memberHas(member, 'ManageMessages') || hasCommandRole(member, message.guild.id)) return null;

    let violation = null;
    let detail = '';
    const link = detectLink(message.content);
    if (link && !isLinkAllowed(message, config, member)) {
        violation = link.kind;
    } else {
        const word = findBannedWord(message.content, config.bannedWords);
        if (word) {
            violation = 'word';
            detail = `mot : ${word}`;
        }
    }
    if (!violation) return null;

    ignoreDeletion(message.id);
    await message.delete().catch(() => {});
    const text = {
        link: `${message.author}, les liens ne sont pas autorisés ici.`,
        invite: `${message.author}, les invitations Discord ne sont pas autorisées ici.`,
        word: `${message.author}, surveille ton langage.`,
    }[violation];
    const notice = await message.channel.send(text).catch(() => null);
    if (notice) setTimeout(() => notice.delete().catch(() => {}), 4000);
    await logViolation(message, violation, detail);
    return violation;
}

// Infractions comptées pour ce membre : celles de plus de 30 jours expirent (avant, elles s'accumulaient pour toujours).
// Les anciennes données (un simple nombre) sont converties en horodatages.
function activeStrikes(config, userId, now = Date.now()) {
    let list = config.autoModStrikes[userId];
    if (typeof list === 'number') list = Array.from({ length: list }, () => now);
    if (!Array.isArray(list)) list = [];
    list = list.filter((at) => now - at < limits.autoModStrikeMs);
    config.autoModStrikes[userId] = list;
    return list;
}

// Auto-modération par mots-clés avec sanctions graduées (Pro).
// Retourne { strikes, action } ou null si aucun mot-clé n'est détecté.
async function enforceKeywordRules(message, config, member) {
    if (config.autoModKeywords.length === 0) return null;
    if (!findBannedWord(message.content, config.autoModKeywords.map((entry) => entry.word))) return null;

    const userId = message.author.id;
    const list = activeStrikes(config, userId);
    list.push(Date.now());
    const strikes = list.length;

    ignoreDeletion(message.id);
    await message.delete().catch(() => {});

    let action = 'warn';
    if (strikes >= 5) action = 'mute';
    else if (strikes >= 3) action = 'serious_warn';

    if (action === 'mute') {
        markBotAction(message.guild.id, 'mute', userId);
        await member.timeout(10 * 60 * 1000, `Auto-modération : mot interdit répété (${strikes} infractions)`).catch(() => {});
    }

    recordCase(message.guild.id, {
        type: 'automod', userId, moderatorId: 'AUTO',
        reason: `Mot interdit détecté (infraction n°${strikes})`,
    });
    return { strikes, action };
}

module.exports = { enforceBasicRules, enforceKeywordRules, activeStrikes };
