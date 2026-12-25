'use strict';

const { limits } = require('../config');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPermitted } = require('../utils/permissions');
const { replyEphemeral } = require('../utils/replies');

module.exports = {
    name: 'removeautorole',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        const role = interaction.options.getRole('role');

        if (!config.autoRoleIds.includes(role.id)) return replyEphemeral(interaction, 'Ce rôle n\'est pas dans la liste des auto-rôles.');
        config.autoRoleIds = config.autoRoleIds.filter((id) => id !== role.id);
        saveGuildConfig(interaction.guild.id);
        return replyEphemeral(interaction, `Le rôle **${role.name}** a été retiré des auto-rôles (${config.autoRoleIds.length}/${limits.autoRoles}).`);
    },
};
