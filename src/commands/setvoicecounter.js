'use strict';

const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPermitted, denyUnlessPro } = require('../utils/permissions');
const { replyEphemeral } = require('../utils/replies');
const { updateVoiceCount } = require('../services/counters');

module.exports = {
    name: 'setvoicecounter',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        if (await denyUnlessPro(interaction, config)) return;

        const channel = interaction.options.getChannel('salon');
        const excludedRole = interaction.options.getRole('role-exclu');

        config.voiceCounterChannelId = channel.id;
        config.voiceCounterExcludedRoleId = excludedRole ? excludedRole.id : null;
        saveGuildConfig(interaction.guild.id);
        updateVoiceCount(interaction.guild);

        return replyEphemeral(interaction,
            `Compteur vocal configuré sur ${channel}.` +
            (excludedRole ? ` Les membres avec le rôle ${excludedRole.name} ne sont pas comptés.` : ''));
    },
};
