'use strict';

const { EmbedBuilder } = require('discord.js');
const { limits } = require('../config');
const { COLORS } = require('../utils/embeds');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

// Envoie un log dans le salon configuré. Accepte un EmbedBuilder ou un simple texte.
async function sendLog(guild, content) {
    const config = getGuildConfig(guild.id);
    if (!config.logChannelId) return;
    const channel = guild.channels.cache.get(config.logChannelId);
    if (!channel?.isTextBased()) return;

    const embed = content instanceof EmbedBuilder
        ? content
        : new EmbedBuilder().setDescription(String(content)).setColor(COLORS.warning).setTimestamp();
    await channel.send({ embeds: [embed] }).catch(() => {});
}

// Enregistre une sanction dans l'historique du serveur et renvoie son numéro de cas.
function recordCase(guildId, { type, userId, moderatorId, reason }) {
    const config = getGuildConfig(guildId);
    config.casesCount += 1;
    config.modLogs.unshift({
        case: config.casesCount,
        type, userId, moderatorId,
        reason: reason || 'Aucune raison fournie',
        timestamp: Date.now(),
    });
    if (config.modLogs.length > limits.modLogs) config.modLogs.length = limits.modLogs;
    saveGuildConfig(guildId);
    return config.casesCount;
}

// Retrouve un cas par son numéro (l'historique garde les 500 derniers cas).
function findCase(guildId, number) {
    return getGuildConfig(guildId).modLogs.find((entry) => entry.case === number) || null;
}

// Formate un identifiant de modérateur : 'AUTO' = le bot, 'DISCORD' = action faite dans Discord sans qu'on sache qui.
function formatModerator(moderatorId) {
    if (moderatorId === 'AUTO') return 'Auto-modération';
    if (moderatorId === 'DISCORD') return 'Discord (auteur inconnu)';
    return `<@${moderatorId}>`;
}

// Actions faites par le bot lui-même : le journal d'audit de Discord les renverra aussi, on ne les enregistre pas deux fois.
const botActions = new Map(); // "serveur:type:membre" -> expiration
function markBotAction(guildId, type, userId) {
    botActions.set(`${guildId}:${type}:${userId}`, Date.now() + 20_000);
    if (botActions.size > 500) for (const [key, until] of botActions) if (until < Date.now()) botActions.delete(key);
}
function wasBotAction(guildId, type, userId) {
    const key = `${guildId}:${type}:${userId}`;
    const until = botActions.get(key);
    if (!until) return false;
    botActions.delete(key);
    return until > Date.now();
}

// Journal d'audit : qui a changé quoi dans la configuration du serveur (visible avec k!audit, copié dans le salon de logs).
function recordAudit(guild, userId, text) {
    const config = getGuildConfig(guild.id);
    config.auditLog.unshift({ at: Date.now(), userId, text: String(text).slice(0, 300) });
    if (config.auditLog.length > limits.auditLog) config.auditLog.length = limits.auditLog;
    saveGuildConfig(guild.id);
    return sendLog(guild, new EmbedBuilder()
        .setColor(COLORS.primary)
        .setAuthor({ name: 'Audit - changement de configuration' })
        .setDescription(`<@${userId}> : ${String(text).slice(0, 300)}`)
        .setTimestamp());
}

const auditAction = (interaction, text) => recordAudit(interaction.guild, interaction.user.id, text);

module.exports = { sendLog, recordCase, findCase, formatModerator, markBotAction, wasBotAction, recordAudit, auditAction };
