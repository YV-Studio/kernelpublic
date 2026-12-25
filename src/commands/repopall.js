'use strict';

const { EmbedBuilder, ChannelType } = require('discord.js');
const { denyUnlessPermitted } = require('../utils/permissions');
const { repopChannel } = require('../services/depop');

module.exports = {
    name: 'repopall',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        await interaction.deferReply();

        const counts = { ok: 0, 'no-backup': 0, failed: 0 };
        const channels = interaction.guild.channels.cache.filter((channel) => channel.type === ChannelType.GuildText);
        for (const channel of channels.values()) counts[await repopChannel(channel)] += 1;

        return interaction.editReply({ embeds: [
            new EmbedBuilder()
                .setTitle('Repop global terminé')
                .setDescription(
                    `**${counts.ok}** salon(s) restauré(s).\n` +
                    (counts['no-backup'] > 0 ? `**${counts['no-backup']}** salon(s) ignoré(s) (aucune sauvegarde : jamais dépopés).\n` : '') +
                    (counts.failed > 0 ? `**${counts.failed}** salon(s) en échec (permissions manquantes ?). Leur sauvegarde est conservée.\n` : '')
                )
                .setColor('#00AAFF')
                .setFooter({ text: `Par ${interaction.user.tag}` })
                .setTimestamp(),
        ] });
    },
};
