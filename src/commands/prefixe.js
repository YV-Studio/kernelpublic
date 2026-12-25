'use strict';

const { PREFIX } = require('../config');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPermitted } = require('../utils/permissions');
const { replyEphemeral } = require('../utils/replies');
const { auditAction } = require('../services/modLog');

const { getPrefix, validatePrefix, MAX_LENGTH } = require('../prefix/prefixes');

const RESET_WORDS = ['reset', 'defaut', 'défaut', 'default'];

// k!prefixe            -> affiche le préfixe du serveur (tout le monde)
// k!prefixe ?          -> change le préfixe (administrateurs et rôles k!permall)
// k!prefixe reset      -> revient au préfixe par défaut
// Les exemples ci-dessous citent le préfixe par défaut : ils sont réécrits avec le préfixe du serveur à l'envoi.
module.exports = {
    name: 'prefixe',
    async execute(interaction) {
        const { guild, client } = interaction;
        const wanted = interaction.options.getString('nouveau');
        const rescue = `Si tu oublies le préfixe, mentionne le bot : <@${client.user.id}> help.`;

        if (!wanted) {
            return interaction.reply(
                `Le préfixe des commandes sur ce serveur est \`${getPrefix(guild.id)}\` (par défaut : \`${PREFIX}\`). Exemple : \`${PREFIX}help\`.\n` +
                `Pour le changer : \`${PREFIX}prefixe <nouveau>\` (1 à ${MAX_LENGTH} caractères, finissant par un symbole). ${rescue}`
            );
        }
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;

        const config = getGuildConfig(guild.id);
        if (RESET_WORDS.includes(wanted.toLowerCase())) {
            config.prefix = null;
            saveGuildConfig(guild.id);
            await auditAction(interaction, `Préfixe remis par défaut (\`${PREFIX}\`)`);
            return interaction.reply(`Le préfixe est revenu au préfixe par défaut : \`${PREFIX}\`. Exemple : \`${PREFIX}help\`.`);
        }

        const error = validatePrefix(wanted);
        if (error) return replyEphemeral(interaction, error);

        config.prefix = wanted === PREFIX ? null : wanted;
        saveGuildConfig(guild.id);
        await auditAction(interaction, `Préfixe changé : \`${wanted}\``);
        return interaction.reply(
            `Le préfixe des commandes est maintenant \`${wanted}\`. Exemple : \`${PREFIX}help\`.\n` +
            `Pour revenir au préfixe par défaut : \`${PREFIX}prefixe reset\`. ${rescue}`
        );
    },
};
