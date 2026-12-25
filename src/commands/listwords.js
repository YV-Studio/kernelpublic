'use strict';

const { getGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPermitted } = require('../utils/permissions');
const { replyEphemeral } = require('../utils/replies');
const { truncate } = require('../utils/text');

module.exports = {
    name: 'listwords',
    async execute(interaction) {
        // La liste des mots interdits est réservée à l'équipe de modération.
        if (await denyUnlessPermitted(interaction, 'ManageMessages')) return;
        const { bannedWords } = getGuildConfig(interaction.guild.id);
        const list = bannedWords.length > 0 ? bannedWords.map((word) => `\`${word}\``).join(', ') : 'Aucun';
        return replyEphemeral(interaction, truncate(`**Mots interdits :** ${list}\n-# Un mot sans étoile bloque le mot entier. \`mot*\` = début, \`*mot\` = fin, \`*mot*\` = partout.`, 2000));
    },
};
