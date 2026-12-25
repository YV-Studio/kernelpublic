'use strict';

const { denyUnlessPermitted } = require('../utils/permissions');
const { repopChannel } = require('../services/depop');

const MESSAGES = {
    ok: 'Ce salon est **restauré** : les permissions d\'origine ont été remises exactement comme avant le `k!depop`.',
    'no-backup': 'Aucune sauvegarde trouvée pour ce salon. Il n\'a probablement pas été dépopé via `k!depop`.',
    failed: 'La restauration a échoué (permissions manquantes ?). La sauvegarde est conservée : réessaie après avoir vérifié mes permissions.',
};

module.exports = {
    name: 'repop',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'ManageChannels')) return;
        await interaction.deferReply();
        const result = await repopChannel(interaction.channel);
        return interaction.editReply(MESSAGES[result]);
    },
};
