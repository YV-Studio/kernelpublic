'use strict';

const { AttachmentBuilder, EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { legalUrl } = require('../utils/legalLinks');
const { askConfirmation } = require('../interactions/confirm');
const { getPrefix } = require('../prefix/prefixes');
const privacy = require('../services/privacy');

const EXPORT_COOLDOWN_MS = 60 * 1000;
const lastExport = new Map(); // userId -> date

const links = () => [['Politique de confidentialité', 'confidentialite'], ['Conditions d\'utilisation', 'cgu'], ['Contact', 'contact'], ['Signaler un contenu', 'signalement']]
    .map(([label, page]) => [label, legalUrl(page)]).filter(([, url]) => url).map(([label, url]) => `[${label}](${url})`).join(' - ');

// k!donnees : les droits de chaque membre sur ses données. Utilisable partout, même par une personne exclue du bot.
module.exports = {
    name: 'donnees',
    async execute(interaction) {
        const userId = interaction.user.id;
        const sub = interaction.options.getSubcommand();
        const prefix = getPrefix(interaction.guild?.id);

        if (sub === 'voir') {
            return interaction.reply({
                embeds: [new EmbedBuilder()
                    .setTitle('Tes données personnelles')
                    .setColor(COLORS.primary)
                    .setDescription([
                        'Le bot garde ton identifiant Discord avec ce que tu fais sur les serveurs où il est présent : nombre de messages, temps en vocal, niveaux, pièces, anniversaire, rappels, confessions, votes, sanctions.',
                        'Il ne garde pas le contenu de tes messages ordinaires et ne vend rien.',
                        '',
                        `\`${prefix}donnees exporter\` : recevoir une copie de tes données`,
                        `\`${prefix}donnees supprimer\` : supprimer tes données`,
                        `\`${prefix}donnees refuser\` : ne plus être compté (messages, vocal, niveaux)`,
                        `\`${prefix}donnees accepter\` : être compté de nouveau`,
                        '',
                        `Suivi : **${privacy.isOptedOut(userId) ? 'refusé' : 'actif'}**`,
                        links(),
                    ].join('\n').trim())],
                flags: EPHEMERAL,
            });
        }

        if (sub === 'exporter') {
            const wait = EXPORT_COOLDOWN_MS - (Date.now() - (lastExport.get(userId) || 0));
            if (wait > 0) return replyEphemeral(interaction, `Patiente ${Math.ceil(wait / 1000)} secondes avant un nouvel export.`);
            lastExport.set(userId, Date.now());
            if (lastExport.size > 500) for (const [id, at] of lastExport) if (Date.now() - at > EXPORT_COOLDOWN_MS) lastExport.delete(id);

            await interaction.deferReply({ flags: EPHEMERAL });
            const data = { exporteLe: new Date().toISOString(), bot: privacy.exportUserData(userId) };
            let note = '';
            try {
                data.site = await privacy.exportSiteData(userId);
            } catch {
                note = '\nLe site du tableau de bord ne répond pas : sa partie manque. Réessaie plus tard pour l\'avoir.';
            }
            const file = new AttachmentBuilder(Buffer.from(JSON.stringify(data, null, 2), 'utf8'), { name: 'mes-donnees-kernel.json' });
            return interaction.editReply({ content: `Voici les données que le bot garde sur toi.${note}`, files: [file] });
        }

        if (sub === 'supprimer') {
            return askConfirmation(interaction, {
                title: 'Supprimer tes données ?',
                description: 'Sur **tous** les serveurs : messages comptés, temps en vocal, niveaux, pièces, anniversaire, rappels, votes, participations et sauvegardes de vocal. Le lien entre toi et tes confessions est supprimé.\n**C\'est définitif.** Les sanctions restent, pour la sécurité des serveurs.\nPense à `k!donnees exporter` avant, si tu veux une copie.',
                flags: EPHEMERAL,
                always: true,
                run: async () => {
                    const { guildIds, kept } = privacy.eraseUserData(userId);
                    const siteDone = await privacy.eraseSiteData(userId);
                    await privacy.refreshSite(guildIds);
                    await interaction.editReply({
                        content: [
                            `C'est fait : tes données sont supprimées (${guildIds.length} serveur(s) concerné(s)).`,
                            ...(siteDone ? [] : ['Le site du tableau de bord ne répond pas : sa partie sera supprimée dès qu\'il répondra.']),
                            ...(kept.length ? ['', '**Gardé :**', ...kept.map((text) => `- ${text}`)] : []),
                            ...(privacy.isOptedOut(userId) ? [] : ['', 'Si tu continues d\'écrire sur ces serveurs, le comptage reprend. Pour l\'arrêter : `k!donnees refuser`.']),
                        ].join('\n').slice(0, 1900),
                        embeds: [], components: [],
                    });
                },
            });
        }

        const refused = sub === 'refuser';
        privacy.setOptOut(userId, refused);
        return replyEphemeral(interaction, refused
            ? 'C\'est noté : tes messages et ton temps en vocal ne sont plus comptés, et tu ne gagnes plus d\'XP, sur aucun serveur. Ce qui est déjà enregistré reste : `k!donnees supprimer` l\'efface.'
            : 'C\'est noté : tes messages, ton temps en vocal et ton XP sont de nouveau comptés.');
    },
};
