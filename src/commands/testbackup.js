'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessBotOwner } = require('../utils/permissions');
const { getBridge } = require('../services/bridge');
const { sizeText } = require('../services/bridge/export');

// k!testbackup site : essai de la copie complète du site du tableau de bord vers le bot, SANS attendre que le stockage soit plein.
// Ici c'est le bot qui propose la copie au site (dans la vraie vie, c'est le site qui la propose au bot). Même chemin de code.
// Résumé du nettoyage : simulation par défaut, suppression réelle seulement avec nettoyer:oui.
function cleanText(clean) {
    if (clean.mode === 'real') {
        return `**Réel** : ${clean.deleted} fichier(s) supprimés du site (${sizeText(clean.freedBytes)} libérés), chacun seulement après SHA-256 identique des deux côtés. ${clean.keptCount} gardés, ${clean.protectedCount} fichiers de code protégés.`;
    }
    return `Simulation (rien supprimé) : ${clean.deleted} fichier(s) seraient supprimés (${sizeText(clean.freedBytes)}), ${clean.protectedCount} fichiers de code protégés. Pour supprimer vraiment : \`nettoyer:oui\`.`;
}

module.exports = {
    name: 'testbackup',
    async execute(interaction) {
        if (await denyUnlessBotOwner(interaction)) return;
        const bridge = getBridge();
        if (!bridge) {
            return replyEphemeral(interaction, 'Le tableau de bord web n\'est pas relié : renseigne `DASHBOARD_API_URL` et `DASHBOARD_API_SECRET` dans `agarder/.env`, redémarre le bot, puis réessaie (`npm run dashtest` vérifie la liaison).');
        }
        const keep = interaction.options.getBoolean('garder') === true;
        const force = interaction.options.getBoolean('tout') === true;
        const clean = interaction.options.getBoolean('nettoyer') === true;

        await interaction.reply({ content: 'Test lancé : je propose une copie au site, puis je la reçois et je la vérifie...', flags: EPHEMERAL });
        try {
            const result = await bridge.testExport({ keep, force, clean });
            const same = result.files === result.expected.files && result.tables === result.expected.tables && result.skippedCount === 0;
            const speed = result.bytes > 0 ? ` (${(result.bytes / 1048576 / result.seconds).toFixed(2)} Mo/s)` : '';
            const embed = new EmbedBuilder()
                .setTitle(same ? 'Test de la copie du site : réussi' : 'Test de la copie du site : à vérifier')
                .setColor(same ? COLORS.success : COLORS.warning)
                .addFields(
                    { name: 'Stockage du site', value: `${sizeText(result.offer.usedBytes)} (${result.offer.percent} % de la limite)`, inline: true },
                    { name: 'Fichiers', value: `${result.files} copiés sur ${result.expected.files} (${sizeText(result.bytes)})`, inline: true },
                    { name: 'Base', value: `${result.tables} tables sur ${result.expected.tables}, ${result.rows} enregistrements`, inline: true },
                    { name: 'Durée', value: `${result.seconds} s${speed}`, inline: true },
                    { name: 'Transfert', value: 'Chaque morceau de 2 Mo est vérifié par SHA-256.', inline: true },
                    { name: 'Vérification SHA-256', value: `${result.files} fichiers contrôlés (voir \`SHA256SUMS.txt\`).${result.cleanup.changedDuringCopy ? ` ${result.cleanup.changedDuringCopy} modifié(s) pendant la copie.` : ''}`, inline: true },
                    { name: 'Nettoyage du site', value: cleanText(result.cleanup) },
                    { name: 'Copie de test', value: result.kept ? `Gardée : \`${result.dir}\`` : 'Supprimée du bot (la vraie copie automatique n\'est pas touchée).' },
                )
                .setFooter({ text: 'Le site a reçu une proposition venue du bot : la copie automatique (stockage presque plein) marche de la même façon.' })
                .setTimestamp();
            if (!same) embed.setDescription(result.skippedCount ? `${result.skippedCount} fichier(s) non copié(s) : pas assez de place sur le bot.` : 'Le nombre de fichiers ou de tables copiés ne correspond pas à ce que le site annonçait (des fichiers ont peut-être changé pendant la copie). Relance le test.');
            return interaction.editReply({ content: '', embeds: [embed] });
        } catch (error) {
            return interaction.editReply({ content: `Test échoué : ${error.message}` });
        }
    },
};
