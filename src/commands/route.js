'use strict';

const { EmbedBuilder } = require('discord.js');
const { getGuildConfig } = require('../storage/guildConfig');
const { getSortedPaliers, getProgress, stepOf } = require('../services/routeGame');
const { progressBar } = require('../utils/text');

module.exports = {
    name: 'route',
    execute(interaction) {
        const config = getGuildConfig(interaction.guild.id);
        const target = interaction.options.getUser('membre') || interaction.user;
        const progress = getProgress(config, target.id);
        const paliers = getSortedPaliers(config);
        const step = stepOf(progress, paliers);
        const current = paliers.find((p) => p.step === step);
        const next = paliers.find((p) => p.step === step + 1);
        const count = config.routeState.count;

        let bar = '';
        if (next) {
            const previousGoal = current?.goal || 0;
            const ratio = Math.min(1, Math.max(0, count - previousGoal) / (next.goal - previousGoal));
            bar = `${progressBar(ratio, 10)} ${Math.round(ratio * 100)} %`;
        }

        const upcoming = paliers.filter((p) => p.step > step).slice(0, 3)
            .map((p) => `**Palier ${p.step}** : atteindre **${p.goal}** -> ${p.title} (+${p.coins} pièces)`)
            .join('\n') || '*Tu as atteint tous les paliers connus.*';

        let rank;
        if (step === 0) rank = paliers.length === 0 ? '*Aucun palier configuré.*' : '*Pas encore commencé : écris `1` dans le salon.*';
        else rank = `**${current.title}** (palier ${step})${current.description ? `\n*${current.description}*` : ''}`;

        let nextText;
        if (next) nextText = `**Palier ${next.step}** : atteindre **${next.goal}**\n${bar}\nCompteur actuel : **${count}** / **${next.goal}**`;
        else nextText = paliers.length === 0 ? '*Aucun palier configuré.*' : '*Tu as atteint le dernier palier connu.*';

        return interaction.reply({ embeds: [
            new EmbedBuilder()
                .setTitle(`Route de l'Infini : ${target.username}`)
                .setThumbnail(target.displayAvatarURL())
                .setColor('#FF6600')
                .addFields(
                    { name: 'Rang actuel', value: rank },
                    { name: 'Prochain palier', value: nextText },
                    {
                        name: 'Statistiques',
                        value: `Chiffres comptés : **${progress.totalCounted || 0}**\nRecord du salon : **${config.routeState.record}**\nPaliers franchis : **${step} / ${paliers.length}**`,
                    },
                    { name: 'Prochains objectifs', value: upcoming },
                )
                .setFooter({ text: `Paliers débloqués : ${step}/${paliers.length}` })
                .setTimestamp(),
        ] });
    },
};
