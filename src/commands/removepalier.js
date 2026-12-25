'use strict';

const { replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

module.exports = {
    name: 'removepalier',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'ModerateMembers', 'Permission Modérateur requise.')) return;
        const config = getGuildConfig(interaction.guild.id);
        const goal = interaction.options.getInteger('objectif');

        const before = config.routePaliers.length;
        config.routePaliers = config.routePaliers.filter((p) => p.goal !== goal);
        if (config.routePaliers.length === before) return replyEphemeral(interaction, `Aucun palier avec l'objectif **${goal}** trouvé.`);

        saveGuildConfig(interaction.guild.id);
        return replyEphemeral(interaction, `Palier **${goal}** supprimé. Il reste **${config.routePaliers.length}** palier(s).`);
    },
};
