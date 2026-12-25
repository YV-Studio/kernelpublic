'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { auditAction } = require('../services/modLog');
const { checkStep, describeStep } = require('../services/escalation');

// k!escalade : sanctions graduées. Quand un membre atteint un nombre d'avertissements actifs, le bot sanctionne tout seul.
//   k!escalade voir | ajouter <avertissements> <mute|kick|ban> [minutes] | retirer <avertissements> | expiration <jours> | vider
module.exports = {
    name: 'escalade',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        const sub = interaction.options.getSubcommand();

        if (sub === 'ajouter') {
            const step = {
                warns: interaction.options.getInteger('avertissements'),
                action: interaction.options.getString('action'),
                minutes: interaction.options.getInteger('minutes') ?? 60,
            };
            const problem = checkStep(step, config.escalation);
            if (problem) return replyEphemeral(interaction, problem);
            config.escalation.push(step.action === 'mute' ? step : { warns: step.warns, action: step.action });
            config.escalation.sort((a, b) => a.warns - b.warns);
            saveGuildConfig(interaction.guild.id);
            await auditAction(interaction, `Palier ajouté : ${describeStep(step)}`);
            return replyEphemeral(interaction, `Palier ajouté : **${describeStep(step)}**. Il s'applique quand un membre atteint ce nombre d'avertissements actifs.`);
        }

        if (sub === 'retirer') {
            const warns = interaction.options.getInteger('avertissements');
            const found = config.escalation.find((step) => step.warns === warns);
            if (!found) return replyEphemeral(interaction, `Aucun palier à ${warns} avertissement(s).`);
            config.escalation = config.escalation.filter((step) => step !== found);
            saveGuildConfig(interaction.guild.id);
            await auditAction(interaction, `Palier retiré : ${describeStep(found)}`);
            return replyEphemeral(interaction, `Palier retiré : ${describeStep(found)}.`);
        }

        if (sub === 'expiration') {
            const days = interaction.options.getInteger('jours');
            config.warnExpireDays = days;
            saveGuildConfig(interaction.guild.id);
            await auditAction(interaction, days ? `Les avertissements expirent après ${days} jour(s)` : 'Les avertissements n\'expirent plus');
            return replyEphemeral(interaction, days
                ? `Les avertissements comptent pendant **${days} jour(s)**. Les plus anciens ne comptent plus pour les paliers.`
                : 'Les avertissements n\'expirent plus.');
        }

        if (sub === 'vider') {
            const count = config.escalation.length;
            config.escalation = [];
            saveGuildConfig(interaction.guild.id);
            if (count) await auditAction(interaction, `Tous les paliers retirés (${count})`);
            return replyEphemeral(interaction, count ? `${count} palier(s) retiré(s).` : 'Il n\'y avait aucun palier.');
        }

        // voir
        const steps = config.escalation.length ? config.escalation.map((step) => `- ${describeStep(step)}`).join('\n') : 'Aucun palier : les avertissements ne déclenchent aucune sanction automatique.';
        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setTitle('Sanctions graduées')
                .setColor(COLORS.primary)
                .setDescription(steps)
                .addFields({ name: 'Expiration des avertissements', value: config.warnExpireDays ? `${config.warnExpireDays} jour(s)` : 'Jamais' })
                .setFooter({ text: 'k!escalade ajouter <avertissements> <mute|kick|ban> [minutes]' })],
            flags: EPHEMERAL,
        });
    },
};
