'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL } = require('../utils/replies');
const { denyUnlessPermitted, denyUnlessPro } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

module.exports = {
    name: 'setantiraid',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        if (await denyUnlessPro(interaction, config)) return;

        const enable = interaction.options.getBoolean('activer');
        const threshold = interaction.options.getInteger('seuil');
        const windowSec = interaction.options.getInteger('fenetre');
        const lockMinutes = interaction.options.getInteger('duree');

        config.antiRaid.enabled = enable;
        if (threshold) config.antiRaid.joinThreshold = threshold;
        if (windowSec) config.antiRaid.joinWindowSec = windowSec;
        if (lockMinutes) config.antiRaid.lockMinutes = lockMinutes;
        saveGuildConfig(interaction.guild.id);

        const { joinThreshold, joinWindowSec, lockMinutes: minutes } = config.antiRaid;
        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setTitle(enable ? 'Anti-raid activé' : 'Anti-raid désactivé')
                .setDescription(enable
                    ? `Si **${joinThreshold} arrivées** ou plus sont détectées en moins de **${joinWindowSec} s**, tous les salons textuels seront verrouillés pendant **${minutes} minutes**.`
                    : 'La protection anti-raid ne surveille plus les arrivées.')
                .setColor(enable ? COLORS.success : COLORS.neutral)],
            flags: EPHEMERAL,
        });
    },
};
