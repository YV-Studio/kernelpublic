'use strict';

const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPermitted } = require('../utils/permissions');
const { replyEphemeral } = require('../utils/replies');
const { checkBannedWord, normalize } = require('../services/textMatch');
const { auditAction } = require('../services/modLog');

// Un mot ne bloque que le mot entier ("con" ne bloque pas "concert"). Étoiles : "insult*" (début), "*ard" (fin), "*mot*" (partout).
module.exports = {
    name: 'addword',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'ManageMessages')) return;
        const config = getGuildConfig(interaction.guild.id);
        const word = normalize(interaction.options.getString('mot')).trim();

        const problem = checkBannedWord(word);
        if (problem) return replyEphemeral(interaction, problem);
        if (config.bannedWords.includes(word)) return replyEphemeral(interaction, `Le mot **${word}** est déjà interdit.`);
        config.bannedWords.push(word);
        saveGuildConfig(interaction.guild.id);
        await auditAction(interaction, `Mot interdit ajouté : \`${word}\``);
        const mode = word.startsWith('*') && word.endsWith('*') ? 'partout dans un mot' : word.endsWith('*') ? 'au début d\'un mot' : word.startsWith('*') ? 'à la fin d\'un mot' : 'comme mot entier';
        return replyEphemeral(interaction, `Mot **${word}** ajouté (bloqué ${mode}). Astuce : \`${word.replace(/\*/g, '')}*\` bloque aussi ses dérivés.`);
    },
};
