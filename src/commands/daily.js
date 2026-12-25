'use strict';

const { EmbedBuilder } = require('discord.js');
const { economy } = require('../config');
const { addCoins } = require('../utils/coins');
const { formatRemaining } = require('../utils/text');
const { replyEphemeral } = require('../utils/replies');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

module.exports = {
    name: 'daily',
    execute(interaction) {
        const config = getGuildConfig(interaction.guild.id);
        const userId = interaction.user.id;

        const remaining = economy.dailyCooldownMs - (Date.now() - (config.lastDaily[userId] || 0));
        if (remaining > 0) {
            return replyEphemeral(interaction, `Tu as déjà récupéré ton bonus. Reviens dans **${formatRemaining(remaining)}**.`);
        }

        let amount = economy.dailyMin + Math.floor(Math.random() * (economy.dailyMax - economy.dailyMin + 1));
        if (config.isPro) amount *= 2;
        config.lastDaily[userId] = Date.now();
        const balance = addCoins(config, userId, amount);
        saveGuildConfig(interaction.guild.id);

        return interaction.reply({ embeds: [
            new EmbedBuilder()
                .setTitle('Bonus quotidien récupéré')
                .setDescription(`**+${amount} pièces**${config.isPro ? ' (doublé grâce à la version Pro)' : ''}`)
                .setColor('#F1C40F')
                .setFooter({ text: `Solde : ${balance} pièces - Reviens dans 24 h` })
                .setTimestamp(),
        ] });
    },
};
