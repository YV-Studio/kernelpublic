'use strict';

const { createChannelSetting } = require('../utils/commandFactories');

module.exports = createChannelSetting({
    name: 'setsuggestion',
    field: 'suggestionChannelId',
    success: (channel) => `Salon de suggestions défini : ${channel}`,
});
