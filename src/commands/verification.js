'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted, denyUnlessPro } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { auditAction } = require('../services/modLog');
const verification = require('../services/verification');
const setup = require('../services/verificationSetup');

// k!verification voir | config | question | panneau | desactiver | installer | membres | desinstaller
// Le bot donne un rôle aux membres vérifiés. C'est à l'administrateur de régler les salons pour que le
// rôle @everyone ne voie que le salon de vérification, et que le rôle de vérification voie le reste.
module.exports = {
    name: 'verification',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        const v = config.verification;
        const sub = interaction.options.getSubcommand();
        // Arrêter ou désinstaller doit toujours être possible, même si le serveur n'est plus Pro (sinon le serveur resterait verrouillé).
        if (sub !== 'desinstaller' && sub !== 'desactiver' && await denyUnlessPro(interaction, config)) return;

        if (sub === 'config') {
            const role = interaction.options.getRole('role');
            if (role.id === interaction.guild.id || role.managed) return replyEphemeral(interaction, 'Choisis un vrai rôle (ni @everyone, ni un rôle de bot).');
            if (!role.editable) return replyEphemeral(interaction, 'Je ne peux pas donner ce rôle : il est placé au-dessus de mon rôle (ou géré par une intégration).');
            const mode = interaction.options.getString('mode');
            const age = interaction.options.getInteger('age');
            const kick = interaction.options.getInteger('expulsion');
            const mustReEnable = !v.enabled;

            v.roleId = role.id;
            if (mode) v.mode = mode;
            if (age !== null && age !== undefined) v.minAccountDays = age;
            if (kick !== null && kick !== undefined) v.kickAfterHours = kick;
            if (v.mode === 'question' && !(v.question && v.answer)) {
                saveGuildConfig(interaction.guild.id);
                return replyEphemeral(interaction, 'Mode question choisi, mais la question n\'est pas réglée : `k!verification question "Ta question" réponse`. La vérification n\'est pas encore active.');
            }
            v.enabled = true;
            if (mustReEnable) v.enabledAt = Date.now(); // les expulsions ne visent que les membres arrivés après ce moment
            saveGuildConfig(interaction.guild.id);
            await auditAction(interaction, `Vérification activée (rôle ${role.name}, mode ${v.mode}, âge ${v.minAccountDays} j, expulsion ${v.kickAfterHours} h)`);
            return replyEphemeral(interaction, 'Vérification **activée**. Publie le bouton avec `k!verification panneau`.'
                + (v.install ? '' : '\nPour que **sans le rôle, il n\'y ait aucun accès** : `k!verification membres` (donne le rôle à ceux déjà là) puis `k!verification installer`.') + (v.kickAfterHours ? `\nLes membres qui arrivent à partir de maintenant et ne se vérifient pas en ${v.kickAfterHours} h seront expulsés.` : ''));
        }

        if (sub === 'question') {
            v.question = interaction.options.getString('texte').trim().slice(0, 45);
            v.answer = interaction.options.getString('reponse').trim().slice(0, 100);
            saveGuildConfig(interaction.guild.id);
            await auditAction(interaction, 'Question de vérification modifiée');
            return replyEphemeral(interaction, 'Question enregistrée (écris cette commande dans un salon réservé au staff : la réponse y est visible). Active le mode avec `k!verification config role:@Role mode:question`.');
        }

        if (sub === 'panneau') {
            if (!v.enabled) return replyEphemeral(interaction, 'Active d\'abord la vérification : `k!verification config @Role`.');
            const channel = interaction.options.getChannel('salon') || interaction.channel;
            if (!channel?.isTextBased()) return replyEphemeral(interaction, 'Choisis un salon textuel.');
            const sent = await channel.send(verification.buildPanel(config)).catch(() => null);
            if (!sent) return replyEphemeral(interaction, 'Je n\'ai pas pu écrire dans ce salon : vérifie mes permissions.');
            return replyEphemeral(interaction, `Panneau publié dans ${channel}.`);
        }

        if (sub === 'desactiver') {
            v.enabled = false;
            saveGuildConfig(interaction.guild.id);
            await auditAction(interaction, 'Vérification désactivée');
            return replyEphemeral(interaction, 'Vérification **désactivée** : plus aucune expulsion automatique. Le bouton déjà publié ne fait plus rien.'
                + (v.install ? '\n**Attention : l\'installation est toujours en place** : les nouveaux membres n\'auront accès à aucun salon. Fais `k!verification desinstaller` pour rouvrir le serveur.' : ''));
        }

        if (sub === 'installer' || sub === 'membres') {
            const channel = interaction.options.getChannel('salon') || interaction.channel;
            const problems = setup.installProblems(interaction.guild, config, channel);
            if (sub === 'membres') {
                if (!config.isPro || !v.roleId) return replyEphemeral(interaction, 'Active d\'abord la vérification avec un rôle : `k!verification config @Rôle`.');
                await interaction.guild.members.fetch().catch(() => {});
                const role = interaction.guild.roles.cache.get(v.roleId);
                const count = role ? setup.withoutRole(interaction.guild, role).length : 0;
                if (!role) return replyEphemeral(interaction, 'Le rôle de vérification est introuvable.');
                if (!count) return replyEphemeral(interaction, 'Tous les membres ont déjà le rôle.');
                return interaction.reply({
                    content: `Donner ${role} à **${count}** membre(s) (bots compris, sinon ils perdraient l'accès) ? C'est long : environ ${Math.max(1, Math.ceil(count / 60))} minute(s), en arrière-plan.`,
                    components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(setup.confirmId('members', interaction.channel.id)).setLabel('Oui, donner le rôle').setStyle(ButtonStyle.Primary))],
                    flags: EPHEMERAL, allowedMentions: { parse: [] },
                });
            }
            if (problems.length) return replyEphemeral(interaction, problems.join('\n'));
            await interaction.guild.members.fetch().catch(() => {});
            return interaction.reply({
                content: setup.installSummary(interaction.guild, config, channel),
                components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(setup.confirmId('install', channel.id)).setLabel('Oui, installer').setStyle(ButtonStyle.Danger))],
                flags: EPHEMERAL, allowedMentions: { parse: [] },
            });
        }

        if (sub === 'desinstaller') return replyEphemeral(interaction, await setup.runUninstall(interaction.guild, config));

        // voir (la réponse n'est jamais affichée)
        return interaction.reply({
            embeds: [new EmbedBuilder().setTitle('Vérification').setColor(COLORS.primary).setDescription([
                `**État :** ${v.enabled ? 'activée' : 'désactivée'}`,
                `**Rôle donné :** ${v.roleId ? `<@&${v.roleId}>` : 'non réglé'}`,
                `**Mode :** ${v.mode}`,
                `**Question :** ${v.question || 'aucune'} ${v.answer ? '(réponse enregistrée)' : ''}`,
                `**Âge minimum du compte :** ${v.minAccountDays ? `${v.minAccountDays} jour(s)` : 'aucun'}`,
                `**Expulsion des non vérifiés :** ${v.kickAfterHours ? `après ${v.kickAfterHours} h` : 'jamais'}`,
                `**Sans le rôle, aucun accès :** ${v.install ? `installé (salon <#${v.install.channelId}>)` : 'pas installé (`k!verification installer`)'}`,
            ].join('\n'))],
            flags: EPHEMERAL,
            allowedMentions: { parse: [] },
        });
    },
};
