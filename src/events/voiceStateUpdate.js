'use strict';

const { Events } = require('discord.js');
const client = require('../client');
const { handleVoiceStateUpdate } = require('../services/voiceTracker');
const { updateVoiceCount } = require('../services/counters');
const { getGuildConfig } = require('../storage/guildConfig');
const { handleVoiceChange } = require('../services/tempVoice');
const { refreshPanel } = require('../interactions/tempVoice');
const { logVoice } = require('../services/journal');
const logger = require('../utils/logger');

client.on(Events.VoiceStateUpdate, (oldState, newState) => {
    handleVoiceStateUpdate(oldState, newState);
    const guild = newState.guild || oldState.guild;
    if (getGuildConfig(guild.id).voiceCounterChannelId) updateVoiceCount(guild);
    logVoice(oldState, newState).catch(error => logger.warn('journal', 'Journal vocal non écrit', error));
    handleVoiceChange(oldState, newState, refreshPanel)
        .catch(error => logger.warn('vocal', 'Changement de vocal non traité sur ' + guild.id, error));
});
