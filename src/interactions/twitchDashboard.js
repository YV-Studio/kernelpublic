'use strict';

const { createLiveDashboard } = require('./liveDashboard');
const { DEFAULT_TITLE, DEFAULT_MESSAGE, hasCredentials } = require('../services/twitch');
const { jobs } = require('../config');

const dashboard = createLiveDashboard({
    key: 'twitch',
    label: 'Twitch',
    color: '#6441a5',
    description: `Configure ici le streamer à surveiller, le salon d'alerte et le ping. Le bot vérifie toutes les ${jobs.twitch / 60000} minutes.`,
    variables: '{streamer} {title} {game} {viewers} {link}',
    fields: {
        channelId: 'twitchAlertChannelId', ping: 'twitchAlertPing', live: 'twitchLive',
        title: 'twitchCustomTitle', message: 'twitchCustomMessage',
    },
    defaults: { title: DEFAULT_TITLE, message: DEFAULT_MESSAGE },
    credentials: { ok: hasCredentials, missing: 'TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET manquants dans le .env' },
    previewVars: (config) => ({
        streamer: config.twitchUsername || 'streamer',
        title: 'Titre du live en cours',
        game: 'Nom du jeu',
        viewers: 123,
        link: `https://twitch.tv/${config.twitchUsername || 'streamer'}`,
    }),
    subject: {
        label: 'Chaîne surveillée',
        buttonLabel: 'Pseudo Twitch',
        modalTitle: 'Pseudo Twitch à surveiller',
        inputLabel: 'Nom d\'utilisateur Twitch (ex : ninja)',
        maxLength: 50,
        isSet: (config) => Boolean(config.twitchUsername),
        display: (config) => (config.twitchUsername ? `**${config.twitchUsername}**` : 'Non défini'),
        currentInput: (config) => config.twitchUsername || '',
        apply: async (config, raw) => {
            const username = raw.toLowerCase().replace(/^@/, '');
            if (!/^\w{1,25}$/.test(username)) return { error: 'Pseudo Twitch invalide (lettres, chiffres et _ uniquement, 25 caractères max).' };
            config.twitchUsername = username;
            return {};
        },
    },
});

module.exports = { handle: dashboard.handle, buildTwitchDashboard: dashboard.build };
