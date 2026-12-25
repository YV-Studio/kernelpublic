'use strict';

const { EmbedBuilder } = require('discord.js');
const client = require('../client');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL } = require('../utils/replies');
const { denyUnlessBotOwner } = require('../utils/permissions');

const SERVERS_PER_PAGE = 10;
const MAX_EMBEDS = 10;

module.exports = {
    name: 'viewserv',
    async execute(interaction) {
        if (await denyUnlessBotOwner(interaction)) return;
        await interaction.deferReply({ flags: EPHEMERAL });

        const lines = [];
        for (const guild of client.guilds.cache.values()) {
            const owner = await guild.fetchOwner().catch(() => null);
            lines.push(`**${guild.name}** (\`${guild.id}\`)\n${guild.memberCount} membres - propriétaire : ${owner ? owner.user.tag : 'inconnu'}`);
        }

        const pages = [];
        for (let i = 0; i < lines.length; i += SERVERS_PER_PAGE) pages.push(lines.slice(i, i + SERVERS_PER_PAGE));
        const embeds = pages.map((page, index) => new EmbedBuilder()
            .setTitle(`Serveurs du bot (${lines.length} au total) - page ${index + 1}/${pages.length}`)
            .setDescription(page.join('\n\n'))
            .setColor(COLORS.blurple)
            .setTimestamp());

        return interaction.editReply({ embeds: embeds.slice(0, MAX_EMBEDS) });
    },
};
