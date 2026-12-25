'use strict';

const { EmbedBuilder, ChannelType } = require('discord.js');
const { denyUnlessPermitted } = require('../utils/permissions');
const { depopChannel } = require('../services/depop');
const { askConfirmation } = require('../interactions/confirm');

// Rend tous les salons textuels invisibles (après confirmation).
async function runDepopAll(interaction) {
    const counts = { ok: 0, already: 0, 'backup-failed': 0, failed: 0 };
    const channels = interaction.guild.channels.cache.filter((channel) => channel.type === ChannelType.GuildText);
    for (const channel of channels.values()) counts[await depopChannel(channel)] += 1;

    const failures = counts['backup-failed'] + counts.failed;
    return interaction.editReply({ content: null, embeds: [
        new EmbedBuilder()
            .setTitle('Dépop global terminé')
            .setDescription(
                `**${counts.ok}** salon(s) rendu(s) invisible(s).\n` +
                (counts.already > 0 ? `**${counts.already}** salon(s) ignoré(s) (déjà dépopés).\n` : '') +
                (failures > 0 ? `**${failures}** salon(s) en échec (permissions manquantes ou sauvegarde impossible).\n` : '') +
                '\nUtilise `k!repopall` pour tout restaurer d\'un coup.'
            )
            .setColor('#9B59B6')
            .setFooter({ text: `Par ${interaction.user.tag}` })
            .setTimestamp(),
    ] });
}

module.exports = {
    name: 'depopall',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        return askConfirmation(interaction, {
            title: 'Rendre TOUS les salons textuels invisibles ?',
            description: 'Chaque salon textuel disparaît pour tous les rôles (seul le rôle du bot garde l\'accès). ' +
                'Les permissions d\'origine sont sauvegardées : `k!repopall` les restaure à l\'identique.',
            run: () => runDepopAll(interaction),
        });
    },
};
