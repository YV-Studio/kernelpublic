'use strict';

const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPermitted, denyUnlessPro } = require('./permissions');
const { replyEphemeral } = require('./replies');
const { auditAction } = require('../services/modLog');

// Fabrique une commande "définir le salon X" : vérifie la permission, enregistre le salon dans
// la configuration et confirme. Un hook optionnel permet d'exécuter une action après l'enregistrement.
function createChannelSetting({ name, field, success, pro = false, nullable = false, disabledMessage, afterSet }) {
    return {
        name,
        async execute(interaction) {
            if (await denyUnlessPermitted(interaction, 'Administrator')) return;
            const config = getGuildConfig(interaction.guild.id);
            if (pro && await denyUnlessPro(interaction, config)) return;

            const channel = interaction.options.getChannel('salon');
            if (!channel) {
                if (!nullable) return replyEphemeral(interaction, 'Salon manquant.');
                config[field] = null;
                saveGuildConfig(interaction.guild.id);
                await auditAction(interaction, `\`k!${name}\` : réglage désactivé`);
                return replyEphemeral(interaction, disabledMessage);
            }

            config[field] = channel.id;
            saveGuildConfig(interaction.guild.id);
            await auditAction(interaction, `\`k!${name}\` : salon défini sur <#${channel.id}>`);
            if (afterSet) await afterSet(interaction, channel, config);
            return replyEphemeral(interaction, success(channel));
        },
    };
}

module.exports = { createChannelSetting };
