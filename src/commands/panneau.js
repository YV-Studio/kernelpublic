'use strict';

const { denyUnlessPermitted } = require('../utils/permissions');
const { replyEphemeral } = require('../utils/replies');
const { postSetupPanel } = require('../services/setupPanel');

// k!panneau [#salon] : republie le panneau de configuration (celui envoyé à l'arrivée du bot).
module.exports = {
    name: 'panneau',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const channel = interaction.options.getChannel('salon') || interaction.channel;

        const sent = await postSetupPanel(interaction.guild, channel);
        if (!sent) return replyEphemeral(interaction, 'Impossible de publier le panneau : il me faut les permissions « Voir le salon », « Envoyer des messages » et « Intégrer des liens » dans ce salon.');
        return replyEphemeral(interaction, `Panneau de configuration publié dans ${channel}.`);
    },
};
