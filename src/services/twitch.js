'use strict';

const { EmbedBuilder } = require('discord.js');
const client = require('../client');
const { applyTemplate } = require('../utils/text');
const logger = require('../utils/logger');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { fetchJson, buildPing } = require('./liveAlerts');

const DEFAULT_TITLE = '{streamer} est en live sur Twitch !';
const DEFAULT_MESSAGE = '**{title}**\n\nJeu : **{game}**\nSpectateurs : {viewers}\n\n[Regarder le live]({link})';

let accessToken = null;
let tokenExpiry = 0;

function hasCredentials() {
    return Boolean(process.env.TWITCH_CLIENT_ID && process.env.TWITCH_CLIENT_SECRET);
}

async function getToken(forceRefresh = false) {
    if (!forceRefresh && accessToken && Date.now() < tokenExpiry) return accessToken;
    try {
        const { data } = await fetchJson('https://id.twitch.tv/oauth2/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                client_id: process.env.TWITCH_CLIENT_ID,
                client_secret: process.env.TWITCH_CLIENT_SECRET,
                grant_type: 'client_credentials',
            }),
        });
        if (!data?.access_token) {
            logger.error('twitch', `Token Twitch invalide : ${JSON.stringify(data)}`);
            return null;
        }
        accessToken = data.access_token;
        tokenExpiry = Date.now() + (data.expires_in - 60) * 1000;
        return accessToken;
    } catch (error) {
        logger.error('twitch', 'Récupération du token Twitch impossible', error);
        return null;
    }
}

async function helix(path) {
    const request = () => fetchJson(`https://api.twitch.tv/helix/${path}`, {
        headers: { 'Client-ID': process.env.TWITCH_CLIENT_ID, Authorization: `Bearer ${accessToken}` },
    });
    let result = await request();
    if (result.status === 401) {
        // Token expiré : un seul rafraîchissement puis une nouvelle tentative.
        if (!(await getToken(true))) return result;
        result = await request();
    }
    return result;
}

async function fetchAvatar(username) {
    try {
        const { data } = await helix(`users?login=${encodeURIComponent(username)}`);
        return data?.data?.[0]?.profile_image_url || null;
    } catch {
        return null;
    }
}

function buildAlert(config, username, stream, avatar) {
    const link = `https://twitch.tv/${username}`;
    const variables = {
        streamer: username,
        title: stream.title || 'Sans titre',
        game: stream.game_name || 'Non précisé',
        viewers: stream.viewer_count,
        link,
    };
    const embed = new EmbedBuilder()
        .setTitle(applyTemplate(config.twitchCustomTitle || DEFAULT_TITLE, variables))
        .setDescription(applyTemplate(config.twitchCustomMessage || DEFAULT_MESSAGE, variables))
        .setColor('#6441a5')
        .setURL(link)
        .setTimestamp();
    if (avatar) embed.setThumbnail(avatar);
    if (stream.thumbnail_url) {
        embed.setImage(`${stream.thumbnail_url.replace('{width}', '1280').replace('{height}', '720')}?t=${Date.now()}`);
    }
    return { embeds: [embed], ...buildPing(config.twitchAlertPing) };
}

async function checkTwitchLive() {
    if (!hasCredentials()) return;

    // Les serveurs sont regroupés par streamer : une seule requête API par chaîne surveillée.
    const watched = new Map(); // username -> [guild]
    for (const guild of client.guilds.cache.values()) {
        const config = getGuildConfig(guild.id);
        if (!config.isPro || !config.twitchAlertChannelId || !config.twitchUsername) continue;
        const username = config.twitchUsername.toLowerCase();
        if (!watched.has(username)) watched.set(username, []);
        watched.get(username).push(guild);
    }
    if (watched.size === 0 || !(await getToken())) return;

    for (const [username, guilds] of watched) {
        try {
            const { data, ok } = await helix(`streams?user_login=${encodeURIComponent(username)}`);
            if (!ok || data?.error) {
                logger.warn('twitch', `Réponse inattendue pour ${username} : ${JSON.stringify(data)}`);
                continue;
            }
            const stream = data.data?.[0] || null;
            let avatar;

            for (const guild of guilds) {
                const config = getGuildConfig(guild.id);

                if (stream && !config.twitchLive) {
                    config.twitchLive = true;
                    saveGuildConfig(guild.id);
                    logger.info('twitch', `${username} est en live : "${stream.title}"`);

                    const channel = guild.channels.cache.get(config.twitchAlertChannelId);
                    if (channel) {
                        if (avatar === undefined) avatar = await fetchAvatar(username);
                        await channel.send(buildAlert(config, username, stream, avatar))
                            .catch((error) => logger.warn('twitch', `Envoi de l'alerte impossible (${guild.name})`, error));
                    }
                } else if (!stream && config.twitchLive) {
                    config.twitchLive = false;
                    saveGuildConfig(guild.id);
                }
            }
        } catch (error) {
            logger.error('twitch', `Vérification impossible pour ${username}`, error);
        }
    }
}

module.exports = { DEFAULT_TITLE, DEFAULT_MESSAGE, hasCredentials, checkTwitchLive };
