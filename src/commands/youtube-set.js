'use strict';

const { EPHEMERAL } = require('../utils/replies');
const { denyUnlessPermitted, denyUnlessPro } = require('../utils/permissions');
const { getGuildConfig } = require('../storage/guildConfig');
const { buildYoutubeDashboard } = require('../interactions/youtubeDashboard');

module.exports = {
    name: 'youtube-set',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        if (await denyUnlessPro(interaction, config)) return;

        return interaction.reply({ ...buildYoutubeDashboard(interaction.guild, config), flags: EPHEMERAL });
    },
};
