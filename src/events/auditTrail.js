'use strict';

// Audit de ce qui se passe DANS Discord : un ban, un débannissement, une expulsion ou un timeout fait à la main
// (clic droit sur le membre) entre dans l'historique des cas, avec son auteur quand le bot peut lire le journal d'audit
// de Discord (permission "Voir les logs du serveur"). Les actions faites par les commandes du bot sont déjà enregistrées :
// elles sont reconnues (markBotAction) et ne sont pas comptées deux fois.

const { Events, AuditLogEvent, EmbedBuilder } = require('discord.js');
const client = require('../client');
const { COLORS } = require('../utils/embeds');
const logger = require('../utils/logger');
const { recordCase, sendLog, wasBotAction } = require('../services/modLog');

const RECENT_MS = 15_000;

// Cherche, dans le journal d'audit de Discord, l'action récente qui vise ce membre. null si impossible (permission absente...).
async function findAuditEntry(guild, type, targetId) {
    try {
        const logs = await guild.fetchAuditLogs({ type, limit: 8 });
        return logs.entries.find((entry) => entry.target?.id === targetId && Date.now() - entry.createdTimestamp < RECENT_MS) || null;
    } catch {
        return null;
    }
}

const LABELS = { ban: 'Ban', unban: 'Unban', kick: 'Kick', mute: 'Timeout', unmute: 'Fin de timeout' };

async function record(guild, type, user, entry, fallbackReason) {
    const executor = entry?.executor;
    if (executor && executor.id === client.user?.id) return; // une action du bot : déjà enregistrée par lui
    const reason = entry?.reason || fallbackReason || 'Aucune raison précisée';
    const moderatorId = executor?.id || 'DISCORD';
    const caseNumber = recordCase(guild.id, { type, userId: user.id, moderatorId, reason });
    await sendLog(guild, new EmbedBuilder()
        .setColor(type === 'unban' || type === 'unmute' ? COLORS.success : COLORS.danger)
        .setAuthor({ name: `${LABELS[type]} (fait dans Discord) - Cas #${caseNumber}` })
        .addFields(
            { name: 'Membre', value: `${user} (${user.tag ?? user.username ?? user.id})`, inline: true },
            { name: 'Modérateur', value: executor ? `${executor} (${executor.tag})` : 'Inconnu (le bot n\'a pas la permission de lire les logs du serveur)', inline: true },
            { name: 'Raison', value: reason },
        )
        .setTimestamp());
}

async function onBan(ban) {
    if (wasBotAction(ban.guild.id, 'ban', ban.user.id)) return;
    const entry = await findAuditEntry(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id);
    await record(ban.guild, 'ban', ban.user, entry, ban.reason);
}

async function onUnban(ban) {
    if (wasBotAction(ban.guild.id, 'unban', ban.user.id)) return;
    const entry = await findAuditEntry(ban.guild, AuditLogEvent.MemberBanRemove, ban.user.id);
    await record(ban.guild, 'unban', ban.user, entry, 'Débannissement');
}

// Un départ ne devient une expulsion que si le journal d'audit le confirme (sinon c'est un simple départ).
async function onMemberRemove(member) {
    if (!member.guild || member.user?.bot) return;
    if (wasBotAction(member.guild.id, 'kick', member.id)) return;
    const entry = await findAuditEntry(member.guild, AuditLogEvent.MemberKick, member.id);
    if (!entry) return;
    await record(member.guild, 'kick', member.user, entry);
}

async function onMemberUpdate(before, after) {
    if (before.partial || !after.guild) return;
    const was = before.communicationDisabledUntilTimestamp || 0;
    const now = after.communicationDisabledUntilTimestamp || 0;
    const active = (until) => until > Date.now();
    let type = null;
    if (active(now) && !active(was)) type = 'mute';
    else if (active(was) && !now) type = 'unmute';
    if (!type || wasBotAction(after.guild.id, type, after.id)) return;
    const entry = await findAuditEntry(after.guild, AuditLogEvent.MemberUpdate, after.id);
    const reason = type === 'mute' ? `Timeout jusqu'à ${new Date(now).toLocaleString('fr-FR')}` : 'Fin de timeout anticipée';
    await record(after.guild, type, after.user, entry, reason);
}

const safe = (name, handler) => (...args) => handler(...args).catch((error) => logger.error('audit', `Audit ${name} impossible`, error));
client.on(Events.GuildBanAdd, safe('ban', onBan));
client.on(Events.GuildBanRemove, safe('unban', onUnban));
client.on(Events.GuildMemberRemove, safe('kick', onMemberRemove));
client.on(Events.GuildMemberUpdate, safe('timeout', onMemberUpdate));

module.exports = { onBan, onUnban, onMemberRemove, onMemberUpdate };
