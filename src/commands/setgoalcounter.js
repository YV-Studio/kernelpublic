'use strict';

const { createChannelSetting } = require('../utils/commandFactories');
const { updateMemberCount } = require('../services/counters');

module.exports = createChannelSetting({
    name: 'setgoalcounter',
    field: 'goalChannelId',
    pro: true,
    success: (channel) => `Salon d'objectif de membres défini : ${channel}`,
    afterSet: (interaction) => updateMemberCount(interaction.guild),
});
