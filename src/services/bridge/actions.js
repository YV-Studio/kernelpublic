'use strict';

const { getGuildConfig, saveGuildConfig } = require('../../storage/guildConfig');
const { CHANNEL_FIELDS, BOOLEAN_FIELDS, MANAGE, isTextChannel } = require('./snapshot');

const { applyOwnerAction } = require('./ownerActions');
const { applyVoiceAction } = require('./voiceActions');
const { applyPrivacyAction } = require('./privacyActions');
const { recordAudit } = require('../modLog');
const { postAnnouncement } = require('../announcements');
const { findSpec, applySetting } = require('../settingsSchema');
const { renameOpenRooms, TEMPLATE_RENAME_FAILED, TEMPLATE_RENAME_PENDING } = require('../tempVoice');

// Noms lisibles pour le journal d'audit (k!audit).
const LABELS = {
    logChannelId: 'Salon des logs', startupChannelId: 'Salon de démarrage', suggestionChannelId: 'Salon des suggestions',
    birthdayChannelId: 'Salon des anniversaires', bugReportChannelId: 'Salon des bug reports', confessionChannelId: 'Salon des confessions',
    antiSpam: 'Anti-spam', levelsEnabled: 'Niveaux', levelMessages: 'Messages de niveau',
};

const SNOWFLAKE = /^\d{17,20}$/;

// Applique un changement demandé depuis le site. Le site est une simple boîte aux lettres : le bot
// revérifie TOUT lui-même (la personne gère bien ce serveur, le réglage est permis, le salon existe).
async function applyAction(client, action) {
    // Actions du propriétaire du bot (quitter un serveur, blacklist) : traitées à part, sans passer par les droits d'un serveur.
    if (typeof action?.field === 'string' && action.field.startsWith('owner_')) return applyOwnerAction(client, action);
    if (action?.field === 'voice') return applyVoiceAction(client, action);
    if (action?.field === 'privacy') return applyPrivacyAction(action);

    const { guildId, userId, field, value } = action || {};
    if (!SNOWFLAKE.test(String(guildId)) || !SNOWFLAKE.test(String(userId))) return { ok: false, message: 'Demande invalide' };

    const guild = client.guilds.cache.get(guildId);
    if (!guild) return { ok: false, message: 'Le bot n\'est plus sur ce serveur' };

    // Droit vérifié en direct auprès de Discord, pas d'après une liste ancienne.
    const member = guild.ownerId === userId ? null : await guild.members.fetch(userId).catch(() => null);
    const allowed = guild.ownerId === userId || Boolean(member?.permissions?.has(MANAGE));
    if (!allowed) return { ok: false, message: 'Tu n\'as plus la permission « Gérer le serveur » sur ce serveur' };

    if (field === 'announce') return postAnnouncement(guild, userId, member, action);

    const config = getGuildConfig(guild.id);
    if (CHANNEL_FIELDS.includes(field)) {
        if (value !== null && value !== '' && value !== undefined) {
            if (!SNOWFLAKE.test(String(value)) || !isTextChannel(guild.channels.cache.get(String(value)))) return { ok: false, message: 'Salon introuvable ou pas un salon textuel' };
            config[field] = String(value);
        } else {
            config[field] = null;
        }
    } else if (BOOLEAN_FIELDS.includes(field)) {
        if (value !== '1' && value !== '0' && typeof value !== 'boolean') return { ok: false, message: 'Valeur invalide' };
        config[field] = value === true || value === '1';
    } else if (findSpec(field)) {
        // Réglages des fonctions (schéma) : validation, Pro et règles croisées dans settingsSchema.
        const previousTemplate = config.tempVoice.template;
        const result = applySetting(guild, field, value);
        if (result.ok) await recordAudit(guild, userId, `Tableau de bord : ${result.spec.label} -> ${result.shown}`).catch(() => {});
        if (result.ok && field === 'tempVoice.template') {
            const renamed = await renameOpenRooms(guild, previousTemplate, config.tempVoice.lobbyId);
            if (renamed.failures.length) return { ok: false, message: TEMPLATE_RENAME_FAILED };
            if (renamed.pending) return { ok: true, message: TEMPLATE_RENAME_PENDING };
        }
        return result.ok ? { ok: true, message: 'Appliqué' } : { ok: false, message: result.message };
    } else {
        return { ok: false, message: 'Réglage inconnu' };
    }
    saveGuildConfig(guild.id);
    // Les changements faits depuis le site sont aussi dans le journal d'audit (k!audit) : on voit qui a changé quoi.
    const shown = BOOLEAN_FIELDS.includes(field) ? (config[field] ? 'activé' : 'désactivé') : (config[field] ? `<#${config[field]}>` : 'désactivé');
    await recordAudit(guild, userId, `Tableau de bord : ${LABELS[field] || field} -> ${shown}`).catch(() => {});
    return { ok: true, message: 'Appliqué' };
}

module.exports = { applyAction };
