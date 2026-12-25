'use strict';

const client = require('../client');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { isOptedOut } = require('./privacy');

const joinTimes = new Map(); // `${guildId}:${userId}` -> timestamp

function keyOf(guildId, userId) {
    return `${guildId}:${userId}`;
}

function closeSession(guildId, userId) {
    const key = keyOf(guildId, userId);
    const joinedAt = joinTimes.get(key);
    if (!joinedAt) return;
    joinTimes.delete(key);
    if (isOptedOut(userId)) return; // suivi refusé (k!donnees refuser)

    const config = getGuildConfig(guildId);
    const seconds = Math.floor((Date.now() - joinedAt) / 1000);
    config.voiceTime[userId] = (config.voiceTime[userId] || 0) + seconds;
    saveGuildConfig(guildId);
}

function handleVoiceStateUpdate(oldState, newState) {
    const member = newState.member || oldState.member;
    if (!member || member.user.bot) return;
    const guildId = (newState.guild || oldState.guild).id;

    if (!oldState.channelId && newState.channelId) {
        joinTimes.set(keyOf(guildId, member.id), Date.now());
    } else if (oldState.channelId && !newState.channelId) {
        closeSession(guildId, member.id);
    }
}

// Au démarrage : démarre le suivi des membres déjà présents en vocal.
function initFromCache() {
    for (const guild of client.guilds.cache.values()) {
        for (const state of guild.voiceStates.cache.values()) {
            if (state.channelId && state.member && !state.member.user.bot) {
                joinTimes.set(keyOf(guild.id, state.id), Date.now());
            }
        }
    }
}

// À l'arrêt : comptabilise les sessions en cours pour ne pas perdre le temps passé en vocal.
function flushSessions() {
    for (const key of [...joinTimes.keys()]) {
        const [guildId, userId] = key.split(':');
        closeSession(guildId, userId);
    }
}

// Suppression des données d'un membre : sa session vocale en cours repart de zéro, dans tous les serveurs.
function forgetUser(userId) {
    for (const key of joinTimes.keys()) if (key.endsWith(`:${userId}`)) joinTimes.set(key, Date.now());
}

module.exports = { forgetUser, handleVoiceStateUpdate, initFromCache, flushSessions };
