'use strict';

const { EmbedBuilder } = require('discord.js');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted, denyUnlessPro } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

module.exports = {
    name: 'setembedcolor',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        if (await denyUnlessPro(interaction, config)) return;

        const color = interaction.options.getString('couleur').trim();
        if (color.toLowerCase() === 'reset') {
            config.embedColor = null;
            saveGuildConfig(interaction.guild.id);
            return replyEphemeral(interaction, 'Couleur réinitialisée (retour aux couleurs par défaut).');
        }
        if (!/^#[0-9A-Fa-f]{6}$/.test(color)) {
            return replyEphemeral(interaction, 'Format invalide. Utilise un code hexadécimal du type `#5865F2`, ou `reset` pour revenir aux couleurs par défaut.');
        }

        config.embedColor = color;
        saveGuildConfig(interaction.guild.id);
        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setTitle('Couleur mise à jour')
                .setDescription('Les messages de bienvenue et d\'au revoir ainsi que les annonces du bot utiliseront désormais cette couleur.')
                .setColor(color)],
            flags: EPHEMERAL,
        });
    },
};
