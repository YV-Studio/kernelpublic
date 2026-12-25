'use strict';

const { setBalance } = require('../utils/coins');
const { replyEphemeral } = require('../utils/replies');
const { denyUnlessGuildOwner } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

module.exports = {
    name: 'definirargent',
    async execute(interaction) {
        if (await denyUnlessGuildOwner(interaction)) return;
        const config = getGuildConfig(interaction.guild.id);
        const target = interaction.options.getUser('utilisateur');
        const amount = interaction.options.getInteger('montant');

        setBalance(config, target.id, amount);
        saveGuildConfig(interaction.guild.id);
        return replyEphemeral(interaction, `Le solde de ${target} est maintenant de **${amount} pièces**.`);
    },
};
