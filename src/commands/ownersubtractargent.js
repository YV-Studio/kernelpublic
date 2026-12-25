'use strict';

const { addCoins, getBalance } = require('../utils/coins');
const { replyEphemeral } = require('../utils/replies');
const { denyUnlessGuildOwner } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

module.exports = {
    name: 'ownersubtractargent',
    async execute(interaction) {
        if (await denyUnlessGuildOwner(interaction)) return;
        const config = getGuildConfig(interaction.guild.id);
        const target = interaction.options.getUser('utilisateur');
        const amount = interaction.options.getInteger('montant');

        const removed = Math.min(amount, getBalance(config, target.id));
        const balance = addCoins(config, target.id, -amount);
        saveGuildConfig(interaction.guild.id);
        return replyEphemeral(interaction, `**-${removed} pièces** retirées à ${target}. Nouveau solde : **${balance}** pièces.`);
    },
};
