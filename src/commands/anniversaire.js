'use strict';

const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { parseBirthday } = require('../services/birthdays');
const { replyEphemeral } = require('../utils/replies');

module.exports = {
    name: 'anniversaire',
    execute(interaction) {
        const date = parseBirthday(interaction.options.getString('date').trim());
        if (!date) return replyEphemeral(interaction, 'Date invalide. Utilise le format **JJ/MM** avec une date existante (ex : 25/12).');

        getGuildConfig(interaction.guild.id).birthdays[interaction.user.id] = date;
        saveGuildConfig(interaction.guild.id);
        return replyEphemeral(interaction, `Anniversaire enregistré le **${date}**.`);
    },
};
