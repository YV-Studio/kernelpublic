'use strict';

const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { denyUnlessStrictGuildOwner } = require('../utils/permissions');
const { replyEphemeral } = require('../utils/replies');
const { auditAction } = require('../services/modLog');


module.exports = {
    name: 'unpermall',
    async execute(interaction) {
        if (await denyUnlessStrictGuildOwner(interaction)) return;
        const config = getGuildConfig(interaction.guild.id);
        const role = interaction.options.getRole('role');

        if (!config.commandRoleIds.includes(role.id)) return replyEphemeral(interaction, `Le rôle **${role.name}** n'était pas autorisé.`);
        config.commandRoleIds = config.commandRoleIds.filter((id) => id !== role.id);
        saveGuildConfig(interaction.guild.id);
        await auditAction(interaction, `\`k!unpermall\` : le rôle **${role.name}** n'a plus accès à toutes les commandes`);
        return replyEphemeral(interaction, `Le rôle **${role.name}** n'a plus accès à toutes les commandes du bot.`);
    },
};
