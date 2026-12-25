'use strict';

const { EmbedBuilder } = require('discord.js');
const { denyUnlessPermitted } = require('../utils/permissions');
const { replyEphemeral } = require('../utils/replies');
const { isValidHttpUrl } = require('../utils/text');

const PLATFORMS = {
    twitch: { name: 'Twitch', color: '#6441a5' },
    youtube: { name: 'YouTube', color: '#FF0000' },
    tiktok: { name: 'TikTok', color: '#010101' },
};

module.exports = {
    name: 'alert',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'ManageMessages')) return;

        const platform = PLATFORMS[interaction.options.getString('plateforme')];
        const channel = interaction.options.getChannel('salon');
        const link = interaction.options.getString('lien').trim();
        const ping = interaction.options.getString('ping');
        if (!isValidHttpUrl(link)) return replyEphemeral(interaction, 'Lien invalide : il doit commencer par http:// ou https://.');

        const content = ping === 'everyone' ? '@everyone' : ping === 'here' ? '@here' : undefined;
        await channel.send({
            content,
            allowedMentions: content ? { parse: ['everyone'] } : { parse: [] },
            embeds: [new EmbedBuilder()
                .setTitle('NOUVEAU LIVE / NOUVELLE VIDÉO')
                .setDescription(`**Titre :** ${interaction.options.getString('titre')}\n\n[Clique ici pour regarder](${link})`)
                .setColor(platform.color)
                .setAuthor({ name: `${platform.name} Alert`, iconURL: interaction.guild.iconURL() || undefined })
                .setFooter({ text: `Par ${interaction.user.username}` })
                .setTimestamp()],
        }).catch(() => null);

        return replyEphemeral(interaction, `Alerte ${platform.name} envoyée dans ${channel}.`);
    },
};
