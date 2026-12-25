'use strict';

const { getGuildConfig } = require('../storage/guildConfig');
const logger = require('../utils/logger');

// Les auto-rôles ne sont donnés qu'à l'arrivée d'un membre. Il n'y a volontairement aucune synchronisation au
// démarrage : elle redonnerait des rôles que les modérateurs ont retirés exprès.
async function assignAutoRoles(member) {
    if (member.user.bot) return;
    const { autoRoleIds } = getGuildConfig(member.guild.id);
    for (const roleId of autoRoleIds) {
        const role = member.guild.roles.cache.get(roleId);
        if (role) await member.roles.add(role).catch((error) => logger.warn('autorole', `Rôle ${roleId} non attribué`, error));
    }
}

module.exports = { assignAutoRoles };
