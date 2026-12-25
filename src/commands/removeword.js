'use strict';

const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPermitted } = require('../utils/permissions');
const { replyEphemeral } = require('../utils/replies');
const { normalize } = require('../services/textMatch');
const { auditAction } = require('../services/modLog');

module.exports = {
    name: 'removeword',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'ManageMessages')) return;
        const config = getGuildConfig(interaction.guild.id);
        const word = normalize(interaction.options.getString('mot')).trim();

        // Les mots enregistrés par d'anciennes versions (avec majuscules ou accents) se retirent aussi.
        const stored = config.bannedWords.filter((existing) => normalize(existing).trim() === word);
        if (stored.length === 0) return replyEphemeral(interaction, `Le mot **${word}** n'était pas dans la liste.`);
        config.bannedWords = config.bannedWords.filter((existing) => !stored.includes(existing));
        saveGuildConfig(interaction.guild.id);
        await auditAction(interaction, `Mot interdit retiré : \`${word}\``);
        return replyEphemeral(interaction, `Mot **${word}** retiré.`);
    },
};
