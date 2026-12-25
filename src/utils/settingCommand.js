'use strict';

const { EPHEMERAL, replyEphemeral } = require('./replies');
const { denyUnlessPermitted, denyUnlessPro } = require('./permissions');
const { getGuildConfig } = require('../storage/guildConfig');
const { applySetting } = require('../services/settingsSchema');
const { recordAudit } = require('../services/modLog');

// Commandes de réglage (Pro, administrateur) qui s'appuient sur le schéma des réglages : mêmes vérifications que le site.
async function guardAdminPro(interaction) {
    if (await denyUnlessPermitted(interaction, 'Administrator')) return true;
    return Boolean(await denyUnlessPro(interaction, getGuildConfig(interaction.guild.id)));
}

// Applique plusieurs réglages [clé, valeur]. S'arrête au premier refus et l'explique.
async function applyPairs(interaction, command, pairs) {
    const lines = [];
    for (const [key, value] of pairs) {
        const result = applySetting(interaction.guild, key, value);
        if (!result.ok) return replyEphemeral(interaction, `${result.message}${lines.length ? `\n(déjà appliqué : ${lines.join(', ')})` : ''}`);
        lines.push(`${result.spec.label} : ${result.shown}`);
        await recordAudit(interaction.guild, interaction.user.id, `\`k!${command}\` : ${result.spec.label} -> ${result.shown}`).catch(() => {});
    }
    return interaction.reply({ content: lines.length ? lines.join('\n') : 'Rien à changer.', flags: EPHEMERAL, allowedMentions: { parse: [] } });
}

module.exports = { guardAdminPro, applyPairs };
