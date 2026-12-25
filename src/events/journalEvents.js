'use strict';

const { Events } = require('discord.js');
const client = require('../client');
const { getGuildConfig } = require('../storage/guildConfig');
const { logDeleted, logEdited, logRoles } = require('../services/journal');
const { handleGhostPing } = require('../services/abuse');
const logger = require('../utils/logger');

const guard = (name, task) => (...args) => Promise.resolve().then(() => task(...args))
    .catch((error) => logger.warn('journal', `${name} non traité`, error));

client.on(Events.MessageDelete, guard('Suppression de message', async (message) => {
    if (!message.guild) return;
    await handleGhostPing(message, getGuildConfig(message.guild.id));
    await logDeleted(message);
}));

client.on(Events.MessageUpdate, guard('Modification de message', (before, after) => logEdited(before, after)));

client.on(Events.GuildMemberUpdate, guard('Changement de rôles', (before, after) => logRoles(before, after)));
