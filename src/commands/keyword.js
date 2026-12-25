'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted, denyUnlessPro } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

module.exports = {
    name: 'keyword',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        if (await denyUnlessPro(interaction, config)) return;

        const sub = interaction.options.getSubcommand();

        if (sub === 'liste') {
            if (config.autoModKeywords.length === 0) return replyEphemeral(interaction, 'Aucun mot interdit configuré.');
            return interaction.reply({
                embeds: [new EmbedBuilder()
                    .setTitle('Mots interdits (auto-modération)')
                    .setDescription(config.autoModKeywords.map((entry) => `\`${entry.word}\``).join(', ').slice(0, 4000))
                    .setColor(COLORS.danger)],
                flags: EPHEMERAL,
            });
        }

        const word = interaction.options.getString('mot').toLowerCase().trim();
        const exists = config.autoModKeywords.some((entry) => entry.word === word);

        if (sub === 'ajouter') {
            if (exists) return replyEphemeral(interaction, `"${word}" est déjà dans la liste.`);
            config.autoModKeywords.push({ word });
            saveGuildConfig(interaction.guild.id);
            return replyEphemeral(interaction, `"${word}" ajouté à l'auto-modération. Les messages contenant ce mot seront supprimés (sanctions graduées à partir de 3 infractions).`);
        }

        if (!exists) return replyEphemeral(interaction, `"${word}" n'était pas dans la liste.`);
        config.autoModKeywords = config.autoModKeywords.filter((entry) => entry.word !== word);
        saveGuildConfig(interaction.guild.id);
        return replyEphemeral(interaction, `"${word}" retiré de l'auto-modération.`);
    },
};
