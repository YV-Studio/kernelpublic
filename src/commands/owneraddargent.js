'use strict';

const { addCoins } = require('../utils/coins');
const { replyEphemeral } = require('../utils/replies');
const { denyUnlessGuildOwner } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

module.exports = {
    name: 'owneraddargent',
    async execute(interaction) {
        if (await denyUnlessGuildOwner(interaction)) return;
        const config = getGuildConfig(interaction.guild.id);
        const target = interaction.options.getUser('utilisateur');
        const amount = interaction.options.getInteger('montant');

        const balance = addCoins(config, target.id, amount);
        saveGuildConfig(interaction.guild.id);
        return replyEphemeral(interaction, `**+${amount} pièces** ajoutées à ${target}. Nouveau solde : **${balance}** pièces.`);
    },
};
