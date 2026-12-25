'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { auditAction } = require('../services/modLog');
const { levels } = require('../config');

// k!levels : activer ou désactiver les niveaux et leurs annonces.
//   k!levels voir | activer | desactiver | messages <oui|non> | vocal <oui|non>
//   k!levels multiplicateur <role> [valeur] | sansxp_salon <salon> | sansxp_role <role>
// "desactiver" : plus d'XP, plus d'annonces, plus de récompenses de rôle (les XP déjà gagnés sont gardés).
// "messages non" : les niveaux continuent (XP, rôles) mais le bot n'annonce plus les montées de niveau.
module.exports = {
    name: 'levels',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        const sub = interaction.options.getSubcommand();

        if (sub === 'activer' || sub === 'desactiver') {
            const enable = sub === 'activer';
            config.levelsEnabled = enable;
            saveGuildConfig(interaction.guild.id);
            await auditAction(interaction, `Niveaux ${enable ? 'activés' : 'désactivés'}`);
            return replyEphemeral(interaction, enable
                ? 'Niveaux **activés** : les membres regagnent de l\'XP en discutant.'
                : 'Niveaux **désactivés** : plus d\'XP, d\'annonces ni de récompenses de rôle. Les XP déjà gagnés sont gardés.');
        }

        if (sub === 'messages') {
            const show = interaction.options.getBoolean('actif');
            config.levelMessages = show;
            saveGuildConfig(interaction.guild.id);
            await auditAction(interaction, `Messages de niveau ${show ? 'activés' : 'désactivés'}`);
            return replyEphemeral(interaction, show
                ? 'Messages de niveau **activés** : le bot annonce les montées de niveau dans le salon.'
                : 'Messages de niveau **désactivés** : les niveaux continuent en silence (XP et récompenses de rôle), sans annonce.');
        }

        if (sub === 'vocal') {
            const enable = interaction.options.getBoolean('actif');
            config.levelVoiceXp = enable;
            saveGuildConfig(interaction.guild.id);
            await auditAction(interaction, `XP en vocal ${enable ? 'activé' : 'désactivé'}`);
            return replyEphemeral(interaction, enable
                ? `XP en vocal **activé** : ${levels.voiceXpPerMinute} XP par minute, seulement à plusieurs dans le salon, ni sourd ni dans le salon AFK. Pas d'annonce en vocal, mais les rôles de niveau sont donnés.`
                : 'XP en vocal **désactivé**.');
        }

        if (sub === 'multiplicateur') {
            const role = interaction.options.getRole('role');
            const value = interaction.options.getNumber('valeur');
            if (value === null || value === undefined || value <= 1) {
                const had = role.id in config.levelMultipliers;
                delete config.levelMultipliers[role.id];
                saveGuildConfig(interaction.guild.id);
                if (had) await auditAction(interaction, `Multiplicateur d'XP retiré pour ${role.name}`);
                return replyEphemeral(interaction, had ? `Multiplicateur retiré pour ${role}.` : `${role} n'avait pas de multiplicateur.`);
            }
            if (Object.keys(config.levelMultipliers).length >= 20 && !(role.id in config.levelMultipliers)) {
                return replyEphemeral(interaction, 'Maximum 20 rôles avec multiplicateur.');
            }
            const clean = Math.round(Math.min(value, levels.maxMultiplier) * 100) / 100;
            config.levelMultipliers[role.id] = clean;
            saveGuildConfig(interaction.guild.id);
            await auditAction(interaction, `Multiplicateur d'XP x${clean} pour ${role.name}`);
            return replyEphemeral(interaction, `Les membres avec ${role} gagnent **x${clean}** d'XP. Si un membre a plusieurs rôles à multiplicateur, seul le plus haut compte.`);
        }

        if (sub === 'sansxp_salon' || sub === 'sansxp_role') {
            const isChannel = sub === 'sansxp_salon';
            const target = isChannel ? interaction.options.getChannel('salon') : interaction.options.getRole('role');
            const list = isChannel ? config.levelNoXpChannels : config.levelNoXpRoles;
            const index = list.indexOf(target.id);
            if (index === -1) {
                if (list.length >= 50) return replyEphemeral(interaction, 'Maximum 50 éléments dans cette liste.');
                list.push(target.id);
            } else {
                list.splice(index, 1);
            }
            saveGuildConfig(interaction.guild.id);
            const added = index === -1;
            await auditAction(interaction, `${added ? 'Plus d\'XP' : 'XP remis'} : ${target.name}`);
            return replyEphemeral(interaction, added
                ? `${target} ne donne plus d'XP${isChannel ? ' (catégorie comprise : tous ses salons)' : ''}.`
                : `${target} donne de nouveau de l'XP.`);
        }

        // voir
        const notPro = config.isPro ? '' : '\n\nLes niveaux sont un avantage **Pro** : ils restent inactifs tant que ce serveur n\'est pas Pro.';
        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setTitle('Niveaux')
                .setColor(COLORS.primary)
                .setDescription(`**Niveaux :** ${config.levelsEnabled ? 'activés' : 'désactivés'}\n**Messages de niveau :** ${config.levelMessages ? 'activés' : 'désactivés'}\n**Récompenses de rôle :** ${Object.keys(config.levelRoles).length}\n**XP en vocal :** ${config.levelVoiceXp ? 'activé' : 'désactivé'}\n**Rôles avec multiplicateur :** ${Object.keys(config.levelMultipliers).length}\n**Salons sans XP :** ${config.levelNoXpChannels.length} | **Rôles sans XP :** ${config.levelNoXpRoles.length}${notPro}`)
                .setFooter({ text: 'k!levels activer | desactiver | messages | vocal | multiplicateur | sansxp_salon | sansxp_role' })],
            flags: EPHEMERAL,
        });
    },
};
