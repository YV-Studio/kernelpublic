'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted, denyUnlessPro } = require('../utils/permissions');
const { getGuildConfig } = require('../storage/guildConfig');
const { formatModerator } = require('../services/modLog');
const { TIMEZONE } = require('../config');

const TYPE_LABELS = {
    ban: 'Ban', kick: 'Kick', mute: 'Mute', unmute: 'Unmute', warn: 'Avertissement', automod: 'Auto-modération',
};
const PAGE_SIZE = 15;

module.exports = {
    name: 'modlogs',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        if (await denyUnlessPro(interaction, config)) return;

        const target = interaction.options.getUser('membre');
        const matching = target ? config.modLogs.filter((log) => log.userId === target.id) : config.modLogs;
        const logs = matching.slice(0, PAGE_SIZE);
        if (logs.length === 0) return replyEphemeral(interaction, target ? `Aucun log pour ${target}.` : 'Aucun log de modération enregistré.');

        const lines = logs.map((log) => {
            const date = new Date(log.timestamp).toLocaleString('fr-FR', { timeZone: TIMEZONE });
            return `**${TYPE_LABELS[log.type] || log.type}** - <@${log.userId}> par ${formatModerator(log.moderatorId)}\n> ${log.reason} - ${date}`;
        });

        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setTitle(`Logs de modération${target ? ` : ${target.username}` : ''}`)
                .setDescription(lines.join('\n\n').slice(0, 4000))
                .setColor(COLORS.danger)
                .setFooter({ text: `${logs.length} log(s) affiché(s) sur ${matching.length}` })],
            flags: EPHEMERAL,
        });
    },
};
