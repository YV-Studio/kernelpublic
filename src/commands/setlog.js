'use strict';

const { createChannelSetting } = require('../utils/commandFactories');

module.exports = createChannelSetting({
    name: 'setlog',
    field: 'logChannelId',
    success: (channel) => `Salon de logs de modération défini : ${channel}`,
});
