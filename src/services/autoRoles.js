'use strict';

const client = require('../client');
const { getGuildConfig } = require('../storage/guildConfig');
const logger = require('../utils/logger');

const syncing = new Set();

// Donne à un membre les auto-rôles qu'il n'a pas.
async function assignAutoRoles(member) {
    if (member.user.bot) return;
    for (const roleId of getGuildConfig(member.guild.id).autoRoleIds) {
        const role = member.guild.roles.cache.get(roleId);
        if (!role?.editable || member.roles.cache.has(roleId)) continue; // rôle trop haut : signalé par k!diagnostic
        await member.roles.add(role).catch((error) => logger.warn('autorole', `Rôle ${roleId} non attribué`, error));
    }
}

// Tous les membres doivent avoir les auto-rôles : rattrape les arrivées manquées (bot éteint, erreur de Discord).
// Voulu par le propriétaire : un auto-rôle retiré à la main est donc redonné.
async function syncAutoRoles(guild) {
    if (syncing.has(guild.id) || !guild.available || getGuildConfig(guild.id).autoRoleIds.length === 0) return;
    syncing.add(guild.id);
    try {
        if (guild.members.cache.size < guild.memberCount) {
            await guild.members.fetch().catch((error) => logger.warn('autorole', `Liste des membres incomplète sur ${guild.name}`, error));
        }
        for (const member of [...guild.members.cache.values()]) {
            if (guild.members.cache.has(member.id)) await assignAutoRoles(member); // parti entre-temps : ignoré
        }
    } finally {
        syncing.delete(guild.id);
    }
}

// Un grand serveur ne doit pas faire attendre les autres.
const syncAllAutoRoles = () => Promise.all([...client.guilds.cache.values()].map((guild) => syncAutoRoles(guild)));

module.exports = { assignAutoRoles, syncAutoRoles, syncAllAutoRoles };
