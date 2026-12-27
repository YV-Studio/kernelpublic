'use strict';

const { EmbedBuilder } = require('discord.js');
const { getGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPermitted } = require('../utils/permissions');
const { replyEphemeral } = require('../utils/replies');
const { applyPairs } = require('../utils/settingCommand');
const { rankInviters, countInvited } = require('../services/invites');
const { COLORS } = require('../utils/embeds');

// k!classement, k!invitations activer [salon] | desactiver
module.exports = {
    name: 'invitations',
    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        if (sub !== 'classement') {
            if (await denyUnlessPermitted(interaction, 'Administrator')) return;
            if (sub === 'desactiver') return applyPairs(interaction, 'invitations', [['invites.enabled', false]]);
            const channel = interaction.options.getChannel('salon');
            return applyPairs(interaction, 'invitations', [['invites.enabled', true], ...(channel ? [['invites.channelId', channel.id]] : [])]);
        }

        const config = getGuildConfig(interaction.guild.id);
        if (!config.invites.enabled) return replyEphemeral(interaction, 'Le suivi des invitations est désactivé. Un administrateur peut l\'activer avec `k!invitations activer`.');
        const top = rankInviters(config);
        if (top.length === 0) return replyEphemeral(interaction, 'Aucune arrivée comptée pour l\'instant. Seules les arrivées depuis l\'activation comptent.');
        return interaction.reply({ embeds: [
            new EmbedBuilder().setTitle('Classement des invitations').setColor(COLORS.primary)
                .setDescription(top.map(({ userId, count }, index) => `**${index + 1}.** <@${userId}> : **${count}** membre(s)`).join('\n'))
                .setFooter({ text: `Toi : ${countInvited(config, interaction.user.id)}. Seuls les membres encore présents comptent.` }),
        ], allowedMentions: { parse: [] } });
    },
};
