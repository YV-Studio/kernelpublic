'use strict';

const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted, actorCanAssignRole } = require('../utils/permissions');
const { truncate } = require('../utils/text');

module.exports = {
    name: 'setup-role',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;

        const channel = interaction.options.getChannel('salon');
        const role = interaction.options.getRole('role');
        const emoji = interaction.options.getString('emoji');

        if (!actorCanAssignRole(interaction, role)) return replyEphemeral(interaction, 'Ce rôle ne peut pas être distribué (rôle géré par une intégration, ou supérieur au tien).');
        if (!role.editable) return replyEphemeral(interaction, 'Je ne peux pas attribuer ce rôle : mon rôle doit être placé au-dessus.');

        const button = new ButtonBuilder()
            .setCustomId(`role_${role.id}`)
            .setLabel(truncate(`Obtenir / Retirer : ${role.name}`, 80))
            .setStyle(ButtonStyle.Primary);
        if (emoji) button.setEmoji(emoji.trim());

        const sent = await channel.send({
            embeds: [new EmbedBuilder()
                .setTitle(interaction.options.getString('titre'))
                .setDescription(interaction.options.getString('description'))
                .setColor('#00FFBB')
                .setTimestamp()],
            components: [new ActionRowBuilder().addComponents(button)],
        }).catch(() => null);

        if (!sent) return replyEphemeral(interaction, 'Impossible de créer le message : emoji invalide, ou permission d\'envoi manquante dans le salon.');
        return replyEphemeral(interaction, `Message de rôle créé dans ${channel}.`);
    },
};
