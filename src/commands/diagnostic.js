'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL } = require('../utils/replies');
const { denyUnlessPermitted } = require('../utils/permissions');
const { runDiagnostic } = require('../services/diagnostic');

// k!diagnostic : vérifie les permissions du bot fonction par fonction. Ne modifie rien.
module.exports = {
    name: 'diagnostic',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const results = runDiagnostic(interaction.guild);
        const todo = results.filter((entry) => entry.state === 'todo');
        const ok = results.filter((entry) => entry.state === 'ok').map((entry) => entry.feature);
        const off = results.filter((entry) => entry.state === 'off').map((entry) => entry.feature);

        const embed = new EmbedBuilder().setTitle('Diagnostic de Kernel').setColor(todo.length ? COLORS.warning : COLORS.success);
        for (const entry of todo) embed.addFields({ name: `A régler : ${entry.feature}`, value: entry.problems.map((line) => `- ${line}`).join('\n').slice(0, 1000) });
        if (ok.length) embed.addFields({ name: 'OK', value: ok.join(', ').slice(0, 1000) });
        if (off.length) embed.addFields({ name: 'Non utilisé sur ce serveur', value: off.join(', ').slice(0, 1000) });
        embed.setFooter({ text: 'Ce test regarde les permissions. Il ne remplace pas un essai réel.' });
        return interaction.reply({ embeds: [embed], flags: EPHEMERAL });
    },
};
