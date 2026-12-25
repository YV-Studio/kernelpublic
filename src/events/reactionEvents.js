'use strict';

const { Events } = require('discord.js');
const client = require('../client');
const { handleReactionRole } = require('../services/reactionRoles');
const { updateStar } = require('../services/starboard');
const logger = require('../utils/logger');

client.on(Events.MessageReactionAdd, (reaction, user) => {
    handleReactionRole(reaction, user, true).catch((error) => logger.error('reactionrole', 'Ajout de réaction mal traité', error));
    updateStar(reaction).catch((error) => logger.warn('starboard', 'Étoile non traitée', error));
});

client.on(Events.MessageReactionRemove, (reaction, user) => {
    handleReactionRole(reaction, user, false).catch((error) => logger.error('reactionrole', 'Retrait de réaction mal traité', error));
    updateStar(reaction).catch((error) => logger.warn('starboard', 'Étoile non traitée', error));
});
