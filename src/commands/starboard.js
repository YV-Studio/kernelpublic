'use strict';

const { EPHEMERAL } = require('../utils/replies');
const { getGuildConfig } = require('../storage/guildConfig');
const { guardAdminPro, applyPairs } = require('../utils/settingCommand');

// k!starboard voir | config | desactiver
module.exports = {
    name: 'starboard',
    async execute(interaction) {
        if (await guardAdminPro(interaction)) return;
        const sub = interaction.options.getSubcommand();
        const board = getGuildConfig(interaction.guild.id).starboard;

        if (sub === 'config') {
            const channel = interaction.options.getChannel('salon');
            const threshold = interaction.options.getInteger('seuil');
            const pairs = [['starboard.channelId', channel.id]];
            if (threshold) pairs.push(['starboard.threshold', threshold]);
            pairs.push(['starboard.enabled', true]);
            return applyPairs(interaction, 'starboard', pairs);
        }
        if (sub === 'desactiver') return applyPairs(interaction, 'starboard', [['starboard.enabled', false]]);

        return interaction.reply({
            content: [
                `**Starboard :** ${board.enabled ? 'activé' : 'désactivé'}`,
                `**Salon :** ${board.channelId ? `<#${board.channelId}>` : 'non réglé'}`,
                `**Étoiles nécessaires :** ${board.threshold}`,
                `**Messages repris :** ${Object.keys(board.posts).length}`,
            ].join('\n'),
            flags: EPHEMERAL, allowedMentions: { parse: [] },
        });
    },
};
