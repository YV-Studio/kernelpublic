'use strict';

const { EmbedBuilder } = require('discord.js');
const { limits } = require('../config');
const { getGuildConfig } = require('../storage/guildConfig');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');

module.exports = {
    name: 'listautoroles',
    execute(interaction) {
        const { autoRoleIds } = getGuildConfig(interaction.guild.id);
        if (autoRoleIds.length === 0) return replyEphemeral(interaction, 'Aucun auto-rôle configuré.');

        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setTitle(`Auto-rôles configurés (${autoRoleIds.length}/${limits.autoRoles})`)
                .setDescription(autoRoleIds.map((id, index) => `**${index + 1}.** <@&${id}>`).join('\n'))
                .setColor('#00FFBB')
                .setFooter({ text: 'Ces rôles sont donnés à tous les membres, anciens et nouveaux.' })
                .setTimestamp()],
            flags: EPHEMERAL,
        });
    },
};
