'use strict';

const { replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted } = require('../utils/permissions');
const { MAX_CHOICES, createPoll, closePoll, findPoll } = require('../services/polls');

module.exports = {
    name: 'sondage',
    async execute(interaction) {
        const sub = interaction.options.getSubcommand();

        if (sub === 'creer') {
            const question = interaction.options.getString('question');
            const choices = [...new Set(interaction.options.getString('options').split(',').map((choice) => choice.trim()).filter(Boolean))];
            if (choices.length < 2 || choices.length > MAX_CHOICES) {
                return replyEphemeral(interaction, `Il faut entre 2 et ${MAX_CHOICES} choix distincts, séparés par des virgules.`);
            }
            if (choices.some((choice) => choice.length > 100)) return replyEphemeral(interaction, 'Chaque choix doit faire 100 caractères maximum.');

            const poll = await createPoll({
                channel: interaction.channel,
                creator: interaction.user,
                question,
                choices,
                durationMinutes: interaction.options.getInteger('duree'),
            }).catch(() => null);
            if (!poll) return replyEphemeral(interaction, 'Impossible de créer le sondage dans ce salon (permissions manquantes ?).');
            return replyEphemeral(interaction, 'Sondage créé.');
        }

        // sub === 'terminer'
        const messageId = interaction.options.getString('message_id').trim();
        const poll = findPoll(interaction.guild.id, messageId);
        if (!poll) return replyEphemeral(interaction, 'Aucun sondage actif avec cet ID.');
        if (poll.creatorId !== interaction.user.id && await denyUnlessPermitted(interaction, 'ManageMessages', 'Seul l\'auteur du sondage ou un modérateur peut le fermer.')) return;

        await closePoll(interaction.guild, messageId);
        return replyEphemeral(interaction, 'Sondage terminé.');
    },
};
