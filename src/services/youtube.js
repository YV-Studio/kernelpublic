'use strict';

const { EmbedBuilder } = require('discord.js');
const client = require('../client');
const { applyTemplate } = require('../utils/text');
const logger = require('../utils/logger');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { jobs } = require('../config');
const { fetchJson, buildPing } = require('./liveAlerts');

const API = 'https://www.googleapis.com/youtube/v3';
const DEFAULT_TITLE = '{channel} est en live sur YouTube !';
const DEFAULT_MESSAGE = '**{title}**\n\nSpectateurs : {viewers}\n\n[Regarder le live]({link})';

function hasApiKey() {
    return Boolean(process.env.YOUTUBE_API_KEY);
}

// Résout un pseudo, un handle, un lien ou un ID de chaîne vers { channelId, channelName } ou { error }.
async function resolveChannel(input) {
    if (!hasApiKey()) return { error: 'YOUTUBE_API_KEY manquant dans le fichier .env.' };

    const raw = input.trim();
    let channelId = null;
    let handle = null;

    const urlMatch = /youtube\.com\/(?:channel\/(UC[\w-]{22})|@([\w.-]+)|c\/([\w.-]+)|user\/([\w.-]+))/i.exec(raw);
    if (urlMatch) {
        channelId = urlMatch[1] || null;
        handle = urlMatch[2] || urlMatch[3] || urlMatch[4] || null;
    } else if (/^UC[\w-]{22}$/.test(raw)) {
        channelId = raw;
    } else {
        handle = raw.replace(/^@/, '');
    }

    const lookup = channelId ? `id=${encodeURIComponent(channelId)}` : `forHandle=${encodeURIComponent(handle)}`;
    try {
        const { data } = await fetchJson(`${API}/channels?part=snippet&${lookup}&key=${process.env.YOUTUBE_API_KEY}`);
        if (data?.error) return { error: `Erreur de l'API YouTube : ${data.error.message || 'inconnue'}` };
        const item = data?.items?.[0];
        if (!item) return { error: 'Chaîne YouTube introuvable. Vérifie le pseudo, l\'ID ou le lien.' };
        return { channelId: item.id, channelName: item.snippet?.title || handle || channelId };
    } catch (error) {
        logger.error('youtube', 'Résolution de la chaîne impossible', error);
        return { error: 'Impossible de contacter l\'API YouTube pour le moment.' };
    }
}

// ----- Quota de l'API YouTube -----
// Le quota gratuit est de 10 000 unités par jour. La recherche (search) coûte 100 unités : toutes les 20 minutes pour UNE
// seule chaîne, cela faisait déjà 7 200 unités par jour. On passe par la liste des dernières vidéos de la chaîne
// (playlistItems, 1 unité) puis le détail de ces vidéos (videos, 1 unité) : 2 unités par vérification.
const DAILY_BUDGET = 9000;       // on garde de la marge sur les 10 000 unités
const COST_PER_CHECK = 2;
const QUOTA_PAUSE_MS = 60 * 60 * 1000;
const state = { pausedUntil: 0, warnedQuota: false, cycle: 0 };

class YoutubeError extends Error {
    constructor(message, reason, status) {
        super(message);
        this.name = 'YoutubeError';
        this.reason = reason;
        this.status = status;
    }
}

async function callApi(endpoint, params) {
    const query = new URLSearchParams({ ...params, key: process.env.YOUTUBE_API_KEY });
    const { data, status } = await fetchJson(`${API}/${endpoint}?${query}`);
    if (data?.error) {
        const reason = data.error.errors?.[0]?.reason || data.error.status || '';
        throw new YoutubeError(data.error.message || 'Erreur API YouTube', reason, status);
    }
    return data;
}

const isQuotaError = (error) => ['quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded'].includes(error?.reason);

// Retourne le direct en cours de la chaîne ({ videoId, title, channelTitle, thumbnail, viewers }) ou null.
// Un direct en cours figure parmi les dernières vidéos de la chaîne (playlist "uploads" : "UC..." devient "UU...").
// Les directs seulement annoncés (sans début réel) et les directs terminés sont ignorés.
async function findLiveVideo(channelId) {
    let playlist;
    try {
        playlist = await callApi('playlistItems', { part: 'contentDetails', playlistId: `UU${channelId.slice(2)}`, maxResults: '5' });
    } catch (error) {
        if (error.reason === 'playlistNotFound' || error.status === 404) return null; // chaîne sans vidéos
        throw error;
    }
    const ids = (playlist.items || []).map((item) => item.contentDetails?.videoId).filter(Boolean);
    if (ids.length === 0) return null;

    const videos = await callApi('videos', { part: 'snippet,liveStreamingDetails', id: ids.join(',') });
    const live = (videos.items || []).find((video) => video.liveStreamingDetails?.actualStartTime && !video.liveStreamingDetails.actualEndTime);
    if (!live) return null;
    const thumbnails = live.snippet?.thumbnails || {};
    return {
        videoId: live.id,
        title: live.snippet?.title || 'Live',
        channelTitle: live.snippet?.channelTitle || '',
        thumbnail: thumbnails.high?.url || thumbnails.medium?.url || thumbnails.default?.url || null,
        viewers: live.liveStreamingDetails.concurrentViewers ?? 'N/A',
    };
}

function buildAlert(config, live) {
    const link = `https://www.youtube.com/watch?v=${live.videoId}`;
    const variables = { channel: live.channelTitle, title: live.title, viewers: live.viewers, link };

    const embed = new EmbedBuilder()
        .setTitle(applyTemplate(config.youtubeCustomTitle || DEFAULT_TITLE, variables))
        .setDescription(applyTemplate(config.youtubeCustomMessage || DEFAULT_MESSAGE, variables))
        .setColor('#FF0000')
        .setURL(link)
        .setTimestamp();
    if (live.thumbnail) embed.setImage(live.thumbnail);
    return { embeds: [embed], ...buildPing(config.youtubeAlertPing) };
}

async function checkYoutubeLive() {
    if (!hasApiKey() || Date.now() < state.pausedUntil) return;

    const watched = new Map(); // channelId -> [guild]
    for (const guild of client.guilds.cache.values()) {
        const config = getGuildConfig(guild.id);
        if (!config.isPro || !config.youtubeAlertChannelId || !config.youtubeChannelId) continue;
        if (!watched.has(config.youtubeChannelId)) watched.set(config.youtubeChannelId, []);
        watched.get(config.youtubeChannelId).push(guild);
    }
    if (watched.size === 0) return;

    // Beaucoup de chaînes : on espace les vérifications pour rester sous le quota (au lieu de tomber en panne à midi).
    const checksPerDay = Math.floor(DAILY_BUDGET / (watched.size * COST_PER_CHECK));
    const runsPerDay = Math.floor(24 * 60 * 60 * 1000 / jobs.youtube);
    const every = Math.max(1, Math.ceil(runsPerDay / Math.max(1, checksPerDay)));
    state.cycle += 1;
    if (state.cycle % every !== 0) return;

    for (const [channelId, guilds] of watched) {
        try {
            const live = await findLiveVideo(channelId);

            for (const guild of guilds) {
                const config = getGuildConfig(guild.id);

                if (live && !config.youtubeLive) {
                    config.youtubeLive = true;
                    config.youtubeLastVideoId = live.videoId;
                    saveGuildConfig(guild.id);
                    logger.info('youtube', `${live.channelTitle} est en live : "${live.title}"`);

                    const channel = guild.channels.cache.get(config.youtubeAlertChannelId);
                    if (channel) {
                        await channel.send(buildAlert(config, live))
                            .catch((error) => logger.warn('youtube', `Envoi de l'alerte impossible (${guild.name})`, error));
                    }
                } else if (!live && config.youtubeLive) {
                    config.youtubeLive = false;
                    saveGuildConfig(guild.id);
                }
            }
            state.warnedQuota = false;
        } catch (error) {
            if (isQuotaError(error)) {
                // Quota épuisé : inutile d'insister, on se met en pause (le quota se renouvelle chaque jour).
                state.pausedUntil = Date.now() + QUOTA_PAUSE_MS;
                if (!state.warnedQuota) logger.warn('youtube', 'Quota de l\'API YouTube épuisé : vérifications en pause pendant 1 heure');
                state.warnedQuota = true;
                return;
            }
            logger.error('youtube', `Vérification impossible pour ${channelId}`, error);
        }
    }
}

module.exports = { DEFAULT_TITLE, DEFAULT_MESSAGE, hasApiKey, resolveChannel, checkYoutubeLive, findLiveVideo, state, DAILY_BUDGET };
