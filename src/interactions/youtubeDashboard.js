'use strict';

const { createLiveDashboard } = require('./liveDashboard');
const { DEFAULT_TITLE, DEFAULT_MESSAGE, hasApiKey, resolveChannel } = require('../services/youtube');
const { jobs } = require('../config');

const dashboard = createLiveDashboard({
    key: 'youtube',
    label: 'YouTube',
    color: '#FF0000',
    description: `Configure ici la chaîne à surveiller, le salon d'alerte et le ping. Le bot vérifie toutes les ${jobs.youtube / 60000} minutes (pour respecter le quota gratuit de l'API YouTube).`,
    variables: '{channel} {title} {viewers} {link}',
    fields: {
        channelId: 'youtubeAlertChannelId', ping: 'youtubeAlertPing', live: 'youtubeLive',
        title: 'youtubeCustomTitle', message: 'youtubeCustomMessage',
    },
    defaults: { title: DEFAULT_TITLE, message: DEFAULT_MESSAGE },
    credentials: { ok: hasApiKey, missing: 'YOUTUBE_API_KEY manquant dans le .env' },
    previewVars: (config) => ({
        channel: config.youtubeChannelName || 'Nom de la chaîne',
        title: 'Titre du live en cours',
        viewers: 123,
        link: 'https://www.youtube.com/watch?v=exemple',
    }),
    subject: {
        label: 'Chaîne surveillée',
        buttonLabel: 'Chaîne YouTube',
        modalTitle: 'Chaîne YouTube à surveiller',
        // Discord limite le libellé d'un champ de formulaire à 45 caractères (49 avant : le bouton plantait) ; le détail est dans l'exemple.
        inputLabel: 'Chaîne : @pseudo, ID (UC...) ou lien',
        inputPlaceholder: 'Ex : @MaChaine, UCxxxxxxxxxxxxxxxxxxxxxx ou https://www.youtube.com/@MaChaine',
        maxLength: 150,
        isSet: (config) => Boolean(config.youtubeChannelId),
        display: (config) => (config.youtubeChannelName ? `**${config.youtubeChannelName}**` : 'Non défini'),
        currentInput: (config) => config.youtubeChannelName || '',
        apply: async (config, raw) => {
            const result = await resolveChannel(raw);
            if (result.error) return { error: result.error };
            config.youtubeChannelId = result.channelId;
            config.youtubeChannelName = result.channelName;
            config.youtubeLastVideoId = null;
            return { notice: `Chaîne YouTube liée : **${result.channelName}**` };
        },
    },
});

module.exports = { handle: dashboard.handle, buildYoutubeDashboard: dashboard.build };
