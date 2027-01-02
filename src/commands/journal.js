'use strict';

const { EPHEMERAL } = require('../utils/replies');
const { getGuildConfig } = require('../storage/guildConfig');
const { guardAdminPro, applyPairs } = require('../utils/settingCommand');

const TYPES = { messages: 'journal.messages', voix: 'journal.voice', roles: 'journal.roles' };

// k!journal voir | salon | type
module.exports = {
    name: 'journal',
    async execute(interaction) {
        if (await guardAdminPro(interaction)) return;
        const sub = interaction.options.getSubcommand();
        const journal = getGuildConfig(interaction.guild.id).journal;

        if (sub === 'salon') {
            const channel = interaction.options.getChannel('salon');
            // Tous les types sont coupés par défaut : sans cela, le salon serait réglé mais resterait vide.
            const nothingOn = !journal.messages && !journal.voice && !journal.roles;
            const types = channel && nothingOn ? Object.values(TYPES).map((key) => [key, true]) : [];
            return applyPairs(interaction, 'journal', [['journal.channelId', channel ? channel.id : null], ...types]);
        }
        if (sub === 'type') {
            return applyPairs(interaction, 'journal', [[TYPES[interaction.options.getString('type')], interaction.options.getBoolean('actif')]]);
        }

        const state = (value) => (value ? 'activé' : 'désactivé');
        return interaction.reply({
            content: [
                `**Salon du journal :** ${journal.channelId ? `<#${journal.channelId}>` : 'non réglé (rien n\'est enregistré)'}`,
                `**Messages modifiés ou supprimés :** ${state(journal.messages)}`,
                `**Entrées et sorties de vocal :** ${state(journal.voice)}`,
                `**Changements de rôles :** ${state(journal.roles)}`,
            ].join('\n'),
            flags: EPHEMERAL, allowedMentions: { parse: [] },
        });
    },
};
