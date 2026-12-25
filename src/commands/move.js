'use strict';

const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted } = require('../utils/permissions');

module.exports = {
    name: 'move',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'MoveMembers')) return;

        const source = interaction.options.getChannel('source');
        const destination = interaction.options.getChannel('destination');
        if (source.id === destination.id) return replyEphemeral(interaction, 'Le salon source et le salon de destination sont identiques.');
        if (source.members.size === 0) return replyEphemeral(interaction, 'Aucun membre dans ce salon.');

        await interaction.deferReply({ flags: EPHEMERAL });
        const members = [...source.members.values()];
        let moved = 0;
        for (const member of members) {
            if (await member.voice.setChannel(destination).then(() => true, () => false)) moved++;
        }
        const failed = members.length - moved;
        return interaction.editReply(
            `**${moved}** membre(s) déplacé(s) vers **${destination.name}**.` +
            (failed > 0 ? ` ${failed} déplacement(s) ont échoué (permissions manquantes ?).` : '')
        );
    },
};
