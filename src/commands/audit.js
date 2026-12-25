'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted } = require('../utils/permissions');
const { getGuildConfig } = require('../storage/guildConfig');

// k!audit : qui a changé quoi dans la configuration du serveur (200 derniers changements).
module.exports = {
    name: 'audit',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        const user = interaction.options.getUser('membre');
        const count = interaction.options.getInteger('nombre') || 15;
        const matching = user ? config.auditLog.filter((entry) => entry.userId === user.id) : config.auditLog;
        if (matching.length === 0) return replyEphemeral(interaction, user ? `Aucun changement enregistré pour ${user}.` : 'Aucun changement de configuration enregistré.');

        const lines = matching.slice(0, count).map((entry) => `<t:${Math.floor(entry.at / 1000)}:d> <t:${Math.floor(entry.at / 1000)}:t> - <@${entry.userId}> : ${entry.text}`);
        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setTitle(`Journal d'audit${user ? ` : ${user.username}` : ''}`)
                .setColor(COLORS.primary)
                .setDescription(lines.join('\n').slice(0, 4000))
                .setFooter({ text: `${Math.min(count, matching.length)} changement(s) affiché(s) sur ${matching.length}` })],
            flags: EPHEMERAL,
        });
    },
};
