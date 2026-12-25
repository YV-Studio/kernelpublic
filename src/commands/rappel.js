'use strict';

const { addReminder } = require('../services/reminders');
const { limits } = require('../config');
const { replyEphemeral } = require('../utils/replies');

module.exports = {
    name: 'rappel',
    execute(interaction) {
        const minutes = interaction.options.getInteger('minutes');
        const message = interaction.options.getString('message');

        const id = addReminder(interaction.guild?.id ?? null, {
            userId: interaction.user.id,
            channelId: interaction.channelId,
            message,
            dueAt: Date.now() + minutes * 60 * 1000,
        });
        if (!id) return replyEphemeral(interaction, `Tu as déjà ${limits.remindersPerUser} rappels en attente : attends qu'un d'eux se déclenche.`);

        const dueAt = Math.floor((Date.now() + minutes * 60 * 1000) / 1000);
        return replyEphemeral(interaction, `Je te rappellerai <t:${dueAt}:R> : *${message}*`);
    },
};
