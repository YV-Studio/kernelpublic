'use strict';

const { EmbedBuilder } = require('discord.js');
const { antiSpam } = require('../config');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL } = require('../utils/replies');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPermitted } = require('../utils/permissions');
const { auditAction } = require('../services/modLog');


module.exports = {
    name: 'antispam',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        const sub = interaction.options.getSubcommand();

        if (sub === 'statut') {
            return interaction.reply({
                embeds: [new EmbedBuilder()
                    .setTitle('Statut de l\'anti-spam')
                    .setColor(config.antiSpam ? COLORS.success : COLORS.danger)
                    .addFields(
                        { name: 'Anti-spam / flood', value: config.antiSpam ? 'Activé' : 'Désactivé', inline: true },
                        { name: 'Limite', value: `${antiSpam.maxMessages} messages / ${antiSpam.windowMs / 1000} s`, inline: true },
                        { name: 'Flood', value: `${antiSpam.floodMaxIdentical} messages identiques / ${antiSpam.floodWindowMs / 1000} s`, inline: true },
                    )
                    .setTimestamp()],
                flags: EPHEMERAL,
            });
        }

        const enable = sub === 'activer';
        config.antiSpam = enable;
        saveGuildConfig(interaction.guild.id);
        await auditAction(interaction, `Anti-spam ${enable ? 'activé' : 'désactivé'}`);
        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setColor(enable ? COLORS.success : COLORS.danger)
                .setTitle(enable ? 'Anti-spam activé' : 'Anti-spam désactivé')
                .setDescription(enable
                    ? 'Le bot supprimera automatiquement les messages en spam et en flood.'
                    : 'La protection anti-spam est maintenant désactivée sur ce serveur.')
                .setTimestamp()],
            flags: EPHEMERAL,
        });
    },
};
