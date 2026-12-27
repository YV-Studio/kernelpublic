'use strict';

const { Events } = require('discord.js');
const client = require('../client');
const { noteInviteCreated, noteInviteDeleted } = require('../services/invites');

client.on(Events.InviteCreate, noteInviteCreated);
client.on(Events.InviteDelete, noteInviteDeleted);
