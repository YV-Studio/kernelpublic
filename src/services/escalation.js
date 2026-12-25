'use strict';

const { EmbedBuilder } = require('discord.js');
const { limits } = require('../config');
const { sendLog, recordCase, markBotAction } = require('./modLog');

const DAY = 24 * 60 * 60 * 1000;
const ACTIONS = ['mute', 'kick', 'ban'];
const ACTION_LABELS = { mute: 'timeout', kick: 'expulsion', ban: 'bannissement' };

// Avertissements encore valables : si le serveur a réglé une expiration (k!escalade expiration), les vieux ne comptent plus.
function activeWarnings(config, userId, now = Date.now()) {
    const list = config.warnings[userId] || [];
    if (!config.warnExpireDays) return list;
    return list.filter((warn) => now - (warn.timestamp || 0) < config.warnExpireDays * DAY);
}

const describeStep = (step) => `${step.warns} avertissement(s) : ${ACTION_LABELS[step.action]}${step.action === 'mute' ? ` de ${step.minutes} min` : ''}`;

// Vérifie les données d'un palier. Retourne un message d'erreur ou null.
function checkStep({ warns, action, minutes }, existing) {
    if (!Number.isInteger(warns) || warns < 1 || warns > 50) return 'Le nombre d\'avertissements doit être entre 1 et 50.';
    if (!ACTIONS.includes(action)) return 'L\'action doit être `mute`, `kick` ou `ban`.';
    if (action === 'mute' && (!Number.isInteger(minutes) || minutes < 1 || minutes > 40320)) return 'La durée du timeout doit être entre 1 et 40320 minutes (28 jours).';
    if (existing.some((step) => step.warns === warns)) return `Il y a déjà un palier à ${warns} avertissement(s) : retire-le d'abord.`;
    if (existing.length >= limits.maxEscalationSteps) return `${limits.maxEscalationSteps} paliers au maximum.`;
    return null;
}

// Applique le palier atteint (le nombre d'avertissements actifs vient de devenir exactement `count`).
// Retourne null s'il n'y a pas de palier, sinon { step, applied, caseNumber? }.
async function applyEscalation(guild, user, member, config, count) {
    const step = config.escalation.find((entry) => entry.warns === count);
    if (!step) return null;
    if (!member) return { step, applied: false };

    const reason = `Palier automatique : ${count} avertissement(s) actif(s)`;
    const can = { mute: member.moderatable, kick: member.kickable, ban: member.bannable }[step.action];
    if (!can) return { step, applied: false };

    // Message privé avant l'action (il ne partirait plus après un kick ou un ban) ; supprimé si l'action échoue.
    const text = {
        mute: `Tu as été **mis en timeout ${step.minutes} min** sur **${guild.name}**.\n**Raison :** ${reason}`,
        kick: `Tu as été **expulsé** de **${guild.name}**.\n**Raison :** ${reason}`,
        ban: `Tu as été **banni** de **${guild.name}**.\n**Raison :** ${reason}`,
    }[step.action];
    const dm = await member.send(text).catch(() => null);

    markBotAction(guild.id, step.action, user.id);
    try {
        if (step.action === 'mute') await member.timeout(step.minutes * 60 * 1000, reason);
        else if (step.action === 'kick') await member.kick(reason);
        else await guild.members.ban(user, { reason });
    } catch {
        await dm?.delete().catch(() => {});
        return { step, applied: false };
    }

    const caseNumber = recordCase(guild.id, { type: step.action, userId: user.id, moderatorId: 'AUTO', reason });
    await sendLog(guild, new EmbedBuilder()
        .setColor('#FF0000')
        .setAuthor({ name: `Palier automatique - Cas #${caseNumber}` })
        .addFields(
            { name: 'Membre', value: `${user} (${user.tag})`, inline: true },
            { name: 'Action', value: describeStep(step), inline: true },
            { name: 'Raison', value: reason },
        )
        .setTimestamp());
    return { step, applied: true, caseNumber };
}

module.exports = { activeWarnings, applyEscalation, checkStep, describeStep, ACTIONS, ACTION_LABELS };
