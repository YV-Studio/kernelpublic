'use strict';

const { Client, GatewayIntentBits, Partials } = require('discord.js');

// Par défaut, seules les mentions d'utilisateurs sont autorisées : un message du bot qui
// reprend du texte saisi par un membre ne peut ainsi jamais déclencher @everyone ou un rôle.
// Les envois qui doivent réellement mentionner un rôle le précisent explicitement.
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildModeration,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.DirectMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildInvites,
    ],
    partials: [Partials.Message, Partials.Channel, Partials.Reaction],
    allowedMentions: { parse: ['users'], repliedUser: false },
});

module.exports = client;
