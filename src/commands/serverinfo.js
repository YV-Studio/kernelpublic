'use strict';

const { EmbedBuilder, ChannelType } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { getMemberBreakdown } = require('../utils/memberStats');
const { getGuildConfig } = require('../storage/guildConfig');

module.exports = {
    name: 'serverinfo',
    async execute(interaction) {
        const { guild } = interaction;
        await interaction.deferReply();

        const { humans, bots } = await getMemberBreakdown(guild);
        const channels = guild.channels.cache;
        const created = Math.floor(guild.createdAt.getTime() / 1000);

        return interaction.editReply({ embeds: [
            new EmbedBuilder()
                .setTitle(guild.name)
                .setThumbnail(guild.iconURL())
                .setColor(COLORS.primary)
                .addFields(
                    { name: 'Propriétaire', value: `<@${guild.ownerId}>`, inline: true },
                    { name: 'Membres', value: `${humans} humains, ${bots} bots`, inline: true },
                    { name: 'Créé le', value: `<t:${created}:F>` },
                    { name: 'Salons textuels', value: `${channels.filter((c) => c.type === ChannelType.GuildText).size}`, inline: true },
                    { name: 'Salons vocaux', value: `${channels.filter((c) => c.type === ChannelType.GuildVoice).size}`, inline: true },
                    { name: 'Rôles', value: `${guild.roles.cache.size}`, inline: true },
                    { name: 'ID du serveur', value: `\`${guild.id}\`` },
                    { name: 'Version', value: getGuildConfig(guild.id).isPro ? 'Pro' : 'Standard', inline: true },
                )
                .setTimestamp(),
        ] });
    },
};
