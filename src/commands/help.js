'use strict';

const { PREFIX } = require('../config');
const { getPrefix } = require('../prefix/prefixes');
const { buildHelpMessage, buildCommandHelp, suggestCommands } = require('../services/help');
const { ensureEmojis } = require('../services/emojis');

module.exports = {
    name: 'help',
    async execute(interaction) {
        const name = interaction.options.getString('commande');
        if (!name) {
            await ensureEmojis(interaction.client);
            return interaction.reply(buildHelpMessage(0, interaction.user.id, interaction.client, getPrefix(interaction.guild?.id), { dm: !interaction.guild }));
        }

        const embeds = buildCommandHelp(name, getPrefix(interaction.guild?.id));
        if (!embeds) {
            const close = suggestCommands(name);
            const hint = close.length ? ` Tu cherchais : ${close.map((entry) => `\`${PREFIX}${entry}\``).join(', ')} ?` : '';
            return interaction.reply(`Commande inconnue : \`${name.slice(0, 50)}\`.${hint} Tape \`${PREFIX}help\` pour voir toutes les commandes.`);
        }
        await interaction.reply({ embeds: [embeds[0]] });
        for (const embed of embeds.slice(1)) await interaction.followUp({ embeds: [embed] });
    },
};
