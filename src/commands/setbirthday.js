'use strict';

const { createChannelSetting } = require('../utils/commandFactories');

module.exports = createChannelSetting({
    name: 'setbirthday',
    field: 'birthdayChannelId',
    success: (channel) => `Salon d'annonces d'anniversaires défini : ${channel}`,
});
