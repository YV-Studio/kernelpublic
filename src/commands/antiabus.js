'use strict';

const { EPHEMERAL } = require('../utils/replies');
const { getGuildConfig } = require('../storage/guildConfig');
const { guardAdminPro, applyPairs } = require('../utils/settingCommand');

// k!antiabus voir | mentions | majuscules | emojis | ghostping
module.exports = {
    name: 'antiabus',
    async execute(interaction) {
        if (await guardAdminPro(interaction)) return;
        const sub = interaction.options.getSubcommand();
        const abuse = getGuildConfig(interaction.guild.id).abuse;
        const on = interaction.options.getBoolean('actif');

        if (sub === 'mentions') {
            const max = interaction.options.getInteger('maximum');
            return applyPairs(interaction, 'antiabus', [...(max ? [['abuse.mentions.max', max]] : []), ['abuse.mentions.enabled', on]]);
        }
        if (sub === 'majuscules') {
            const percent = interaction.options.getInteger('pourcentage');
            return applyPairs(interaction, 'antiabus', [...(percent ? [['abuse.caps.percent', percent]] : []), ['abuse.caps.enabled', on]]);
        }
        if (sub === 'emojis') {
            const max = interaction.options.getInteger('maximum');
            return applyPairs(interaction, 'antiabus', [...(max ? [['abuse.emojis.max', max]] : []), ['abuse.emojis.enabled', on]]);
        }
        if (sub === 'ghostping') return applyPairs(interaction, 'antiabus', [['abuse.ghostPing', on]]);

        const state = (value) => (value ? 'activé' : 'désactivé');
        return interaction.reply({
            content: [
                `**Mentions :** ${state(abuse.mentions.enabled)} (maximum ${abuse.mentions.max} par message)`,
                `**Majuscules :** ${state(abuse.caps.enabled)} (à partir de ${abuse.caps.percent} % sur ${abuse.caps.minLength} lettres au moins)`,
                `**Emojis :** ${state(abuse.emojis.enabled)} (maximum ${abuse.emojis.max} par message)`,
                `**Mentions fantômes :** ${state(abuse.ghostPing)}`,
                'Les membres avec « Gérer les messages » ne sont jamais concernés.',
            ].join('\n'),
            flags: EPHEMERAL, allowedMentions: { parse: [] },
        });
    },
};
