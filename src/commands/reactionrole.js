'use strict';

const { EPHEMERAL } = require('../utils/replies');
const { denyUnlessPermitted } = require('../utils/permissions');
const { getGuildConfig } = require('../storage/guildConfig');
const { buildRRDashboard } = require('../interactions/reactionRoleDashboard');

module.exports = {
    name: 'reactionrole',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        return interaction.reply({ ...buildRRDashboard(interaction.guild, getGuildConfig(interaction.guild.id)), flags: EPHEMERAL });
    },
};
