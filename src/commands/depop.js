'use strict';

const { denyUnlessPermitted } = require('../utils/permissions');
const { depopChannel } = require('../services/depop');

const MESSAGES = {
    ok: 'Ce salon est maintenant **invisible pour tous les rôles** (seul le rôle du bot garde l\'accès, pour pouvoir le restaurer). Utilise `k!repop` pour restaurer les permissions d\'origine.',
    already: 'Ce salon est déjà dépopé. Utilise `k!repop` d\'abord.',
    'backup-failed': 'Impossible de sauvegarder les permissions. Le salon n\'a **pas** été modifié, pour éviter de perdre les permissions d\'origine.',
    failed: 'Impossible de modifier les permissions du salon (permissions manquantes ?). Rien n\'a été changé.',
};

module.exports = {
    name: 'depop',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'ManageChannels')) return;
        await interaction.deferReply();
        const result = await depopChannel(interaction.channel);
        return interaction.editReply(MESSAGES[result]);
    },
};
