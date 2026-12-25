'use strict';

const { EmbedBuilder } = require('discord.js');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted } = require('../utils/permissions');

module.exports = {
    name: 'partenariat',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;

        const channel = interaction.options.getChannel('salon') || interaction.channel;
        const partner = interaction.options.getUser('avec');
        const role = interaction.options.getRole('mention');
        const image = interaction.options.getAttachment('image');
        const text = interaction.options.getString('message')?.trim();

        if (image && !image.contentType?.startsWith('image/')) {
            return replyEphemeral(interaction, 'Le fichier joint doit être une image.');
        }
        await interaction.deferReply({ flags: EPHEMERAL });

        // Le texte est rédigé par un administrateur : toutes les mentions y sont autorisées.
        if (text) await channel.send({ content: text, allowedMentions: { parse: ['users', 'roles', 'everyone'] } }).catch(() => null);

        const embed = new EmbedBuilder()
            .setAuthor({ name: interaction.guild.name, iconURL: interaction.guild.iconURL() || undefined })
            .setDescription(
                `**Partenariat effectué avec** → ${partner || '*non précisé*'}\n` +
                `**Mention** → ${role || '*aucune mention*'}`
            )
            .setColor('#9B59B6')
            .setFooter({ text: `Effectué par ${interaction.user.username}` })
            .setTimestamp();
        if (image) embed.setImage(image.url);

        const sent = await channel.send({
            content: role ? `${role}` : undefined,
            embeds: [embed],
            allowedMentions: role ? { roles: [role.id] } : { parse: [] },
        }).catch(() => null);

        // Le message de commande (qui répète le texte de l'annonce) est supprimé, sauf s'il porte l'image
        // affichée dans l'annonce : la supprimer la ferait disparaître.
        if (sent && !image) await interaction.deleteInvocation();

        return interaction.editReply(sent ? `Partenariat annoncé dans ${channel}.` : `Impossible d'envoyer l'annonce dans ${channel} (permissions manquantes ?).`);
    },
};
