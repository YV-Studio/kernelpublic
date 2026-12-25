'use strict';

const { limits } = require('../config');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { denyUnlessStrictGuildOwner } = require('../utils/permissions');
const { replyEphemeral } = require('../utils/replies');
const { auditAction } = require('../services/modLog');


// !permall @role : le propriétaire du serveur autorise un rôle à utiliser toutes les commandes du bot.
// Réservé au propriétaire du serveur (ni administrateur, ni rôle déjà autorisé, ni propriétaire du bot) : c'est
// lui seul qui décide qui peut piloter le bot sur son serveur. La hiérarchie des rôles reste appliquée.
module.exports = {
    name: 'permall',
    async execute(interaction) {
        if (await denyUnlessStrictGuildOwner(interaction)) return;
        const { guild } = interaction;
        const config = getGuildConfig(guild.id);
        const role = interaction.options.getRole('role');

        // Les rôles supprimés du serveur sont retirés de la liste.
        const existing = config.commandRoleIds.filter((id) => guild.roles.cache.has(id));
        if (existing.length !== config.commandRoleIds.length) {
            config.commandRoleIds = existing;
            saveGuildConfig(guild.id);
        }

        if (!role) {
            const names = config.commandRoleIds.map((id) => guild.roles.cache.get(id).name);
            return replyEphemeral(interaction, names.length === 0
                ? 'Aucun rôle n\'est autorisé à utiliser toutes les commandes. Pour en ajouter un : `k!permall @role`.'
                : `Rôles autorisés à utiliser toutes les commandes (${names.length}/${limits.commandRoles}) : ${names.map((name) => `**${name}**`).join(', ')}.`);
        }
        if (role.id === guild.id) return replyEphemeral(interaction, 'Le rôle @everyone ne peut pas être autorisé : tous les membres auraient accès à toutes les commandes.');
        if (role.managed) return replyEphemeral(interaction, 'Un rôle géré par une intégration (bot) ne peut pas être autorisé.');
        if (config.commandRoleIds.includes(role.id)) return replyEphemeral(interaction, `Le rôle **${role.name}** est déjà autorisé.`);
        if (config.commandRoleIds.length >= limits.commandRoles) {
            return replyEphemeral(interaction, `Limite de **${limits.commandRoles} rôles** atteinte. Retires-en un avec \`k!unpermall @role\`.`);
        }

        config.commandRoleIds.push(role.id);
        saveGuildConfig(guild.id);
        await auditAction(interaction, `\`k!permall\` : le rôle **${role.name}** a maintenant accès à TOUTES les commandes`);
        return replyEphemeral(interaction,
            `Les membres du rôle **${role.name}** peuvent maintenant utiliser **toutes** les commandes du bot (modération, configuration, rôles...). ` +
            'La hiérarchie des rôles reste appliquée : ils ne peuvent pas sanctionner un membre au-dessus d\'eux. ' +
            'Pour retirer cet accès : `k!unpermall @role`.');
    },
};
