'use strict';

const { createChannelSetting } = require('../utils/commandFactories');
const { updateGuildDashboard } = require('../services/dashboard');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

module.exports = createChannelSetting({
    name: 'setdashboard',
    field: 'dashboardChannelId',
    nullable: true,
    disabledMessage: 'Tableau de bord désactivé.',
    success: (channel) => `Tableau de bord défini dans ${channel}. Il se met à jour automatiquement toutes les 10 minutes.`,
    afterSet: async (interaction) => {
        // Le salon change : l'ancien message de tableau de bord ne doit plus être réutilisé.
        const config = getGuildConfig(interaction.guild.id);
        config.dashboardMessageId = null;
        saveGuildConfig(interaction.guild.id);
        await updateGuildDashboard(interaction.guild).catch(() => {});
    },
});
