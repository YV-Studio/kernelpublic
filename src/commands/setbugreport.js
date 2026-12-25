'use strict';

const { createChannelSetting } = require('../utils/commandFactories');

module.exports = createChannelSetting({
    name: 'setbugreport',
    field: 'bugReportChannelId',
    success: (channel) => `Les bug reports seront envoyés dans ${channel}.`,
});
