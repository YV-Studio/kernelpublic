'use strict';

const { createChannelSetting } = require('../utils/commandFactories');

module.exports = createChannelSetting({
    name: 'setstartup',
    field: 'startupChannelId',
    success: (channel) => `Le message de démarrage sera envoyé dans ${channel} à chaque redémarrage du bot.`,
});
