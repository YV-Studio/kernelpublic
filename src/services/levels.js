'use strict';

const { ChannelType } = require('discord.js');
const client = require('../client');
const { levels } = require('../config');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { isOptedOut } = require('./privacy');

function xpForLevel(level) {
    return 50 * level * level;
}

function levelFromXp(xp) {
    let level = 0;
    while (xpForLevel(level + 1) <= xp) level++;
    return level;
}

// Meilleur multiplicateur parmi les rôles du membre (1 s'il n'en a aucun). Les multiplicateurs ne s'additionnent pas.
function xpMultiplier(config, member) {
    let best = 1;
    for (const [roleId, value] of Object.entries(config.levelMultipliers || {})) {
        if (member.roles?.cache?.has(roleId) && Number(value) > best) best = Number(value);
    }
    return Math.min(best, levels.maxMultiplier);
}

// Le membre ou le salon est-il exclu de l'XP ? Pour un salon : le salon, sa catégorie, et pour un fil le salon parent.
function isExcludedFromXp(config, member, channel) {
    if (isOptedOut(member.id)) return true; // suivi refusé (k!donnees refuser)
    if ((config.levelNoXpRoles || []).some((roleId) => member.roles?.cache?.has(roleId))) return true;
    if (!channel) return false;
    const ids = [channel.id, channel.parentId, channel.parent?.parentId].filter(Boolean);
    return ids.some((id) => (config.levelNoXpChannels || []).includes(id));
}

// Ajoute de l'XP et attribue le rôle de niveau configuré.
// Retourne { level, role } si le membre vient de monter de niveau, sinon null.
async function addXp(config, member, amount) {
    const userId = member.id;
    const before = levelFromXp(config.levelXp[userId] || 0);
    config.levelXp[userId] = (config.levelXp[userId] || 0) + amount;
    const after = levelFromXp(config.levelXp[userId]);
    if (after <= before) return null;

    const roleId = config.levelRoles[after];
    const role = roleId ? member.guild.roles.cache.get(roleId) : null;
    if (role && !member.roles.cache.has(role.id)) {
        await member.roles.add(role).catch(() => {});
        return { level: after, role };
    }
    return { level: after, role: null };
}

// XP de discussion (avec délai anti-abus, multiplicateur de rôle, salons et rôles exclus).
async function grantChatXp(config, member, channel = null) {
    const userId = member.id;
    const now = Date.now();
    if (isExcludedFromXp(config, member, channel)) return null;
    if (now - (config.lastLevelMessageXp[userId] || 0) < levels.cooldownMs) return null;
    config.lastLevelMessageXp[userId] = now;

    const base = levels.minXp + Math.floor(Math.random() * (levels.maxXp - levels.minXp + 1));
    return addXp(config, member, Math.round(base * xpMultiplier(config, member)));
}

// Un message de discussion : XP, récompense de rôle, annonce. Respecte les réglages du serveur.
//   levelsEnabled = false : rien du tout (ni XP, ni rôle, ni annonce).
//   levelMessages = false : XP et rôles continuent, mais aucune annonce dans le salon.
// Retourne true si le membre vient de monter de niveau (les données doivent alors être enregistrées sans attendre).
async function awardChatLevels(message, member, config) {
    if (!config.levelsEnabled) return false;
    const levelUp = await grantChatXp(config, member, message.channel);
    if (!levelUp) return false;
    if (config.levelMessages) {
        const text = levelUp.role
            ? `${message.author} passe **niveau ${levelUp.level}** et débloque le rôle **${levelUp.role.name}**.`
            : `${message.author} passe **niveau ${levelUp.level}**.`;
        await message.channel.send(text).catch(() => {});
    }
    return true;
}

// Membres qui gagnent de l'XP en vocal dans ce salon : humains, ni sourds, et au moins 2 humains dans le salon
// (sinon on pourrait gagner de l'XP seul, sans rien faire). Pas dans le salon AFK.
function voiceEarners(channel) {
    if (!channel || channel.id === channel.guild.afkChannelId) return [];
    const humans = [...channel.members.values()].filter((member) => !member.user.bot);
    if (humans.length < 2) return [];
    return humans.filter((member) => !member.voice?.deaf);
}

// Tâche d'une minute : XP vocal pour tous les serveurs Pro qui l'ont activé.
// Pas d'annonce (un salon vocal n'est pas fait pour ça) : seul le rôle de récompense est donné.
async function awardVoiceXp() {
    for (const guild of client.guilds.cache.values()) {
        const config = getGuildConfig(guild.id);
        if (!config.isPro || !config.levelsEnabled || !config.levelVoiceXp) continue;

        let changed = false;
        const voiceChannels = guild.channels.cache.filter((channel) => channel.type === ChannelType.GuildVoice || channel.type === ChannelType.GuildStageVoice);
        for (const channel of voiceChannels.values()) {
            for (const member of voiceEarners(channel)) {
                if (isExcludedFromXp(config, member, channel)) continue;
                await addXp(config, member, Math.round(levels.voiceXpPerMinute * xpMultiplier(config, member)));
                changed = true;
            }
        }
        if (changed) saveGuildConfig(guild.id);
    }
}

// Classement : [{ userId, xp, level }] du plus haut au plus bas.
function rankMembers(config, limit = 10) {
    return Object.entries(config.levelXp)
        .filter(([, xp]) => xp > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([userId, xp]) => ({ userId, xp, level: levelFromXp(xp) }));
}

function positionOf(config, userId) {
    const xp = config.levelXp[userId] || 0;
    if (xp <= 0) return null;
    return Object.values(config.levelXp).filter((other) => other > xp).length + 1;
}

module.exports = { xpForLevel, levelFromXp, xpMultiplier, isExcludedFromXp, addXp, grantChatXp, awardChatLevels, awardVoiceXp, voiceEarners, rankMembers, positionOf };
