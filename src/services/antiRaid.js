'use strict';

const { ChannelType, PermissionFlagsBits } = require('discord.js');
const client = require('../client');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { setLongTimeout, clearLongTimeout } = require('../utils/timers');
const logger = require('../utils/logger');

const recentJoins = new Map();   // guildId -> [timestamps]
const unlockTimers = new Map();  // guildId -> handle

// Enregistre une arrivée et indique si le seuil de détection est dépassé.
function registerJoin(guildId, config) {
    if (!config.antiRaid.enabled) return false;
    const now = Date.now();
    const windowMs = config.antiRaid.joinWindowSec * 1000;
    const joins = (recentJoins.get(guildId) || []).filter((t) => now - t < windowMs);
    joins.push(now);
    recentJoins.set(guildId, joins);
    return joins.length >= config.antiRaid.joinThreshold;
}

function readSendPermission(channel, everyoneId) {
    const overwrite = channel.permissionOverwrites.cache.get(everyoneId);
    if (overwrite?.allow.has(PermissionFlagsBits.SendMessages)) return true;
    if (overwrite?.deny.has(PermissionFlagsBits.SendMessages)) return false;
    return null;
}

const locking = new Set();       // guildId dont le verrouillage est en cours d'application

// Verrouille les salons textuels. L'état précédent de chaque salon et l'heure de fin sont
// enregistrés AVANT de toucher au premier salon, puis complétés salon après salon : même si le bot
// s'arrête en cours de route, ou si d'autres arrivées déclenchent la détection pendant l'opération,
// aucun salon ne reste verrouillé sans trace. Les salons verrouillés à la main (!lock) ne sont pas touchés.
// Retourne false si un verrouillage anti-raid est déjà en cours.
async function triggerLock(guild, config) {
    if (locking.has(guild.id)) return false;
    if (config.raidLock) {
        if (config.raidLock.until > Date.now()) return false;
        await releaseLock(guild); // verrouillage périmé jamais levé (arrêt du bot) : on restaure avant d'en refaire un
    }

    locking.add(guild.id);
    try {
        const everyone = guild.roles.everyone;
        const lock = { until: Date.now() + config.antiRaid.lockMinutes * 60 * 1000, channels: {} };
        config.raidLock = lock;
        saveGuildConfig(guild.id);
        scheduleUnlock(guild.id);

        const channels = guild.channels.cache.filter((c) => c.type === ChannelType.GuildText);
        for (const channel of channels.values()) {
            if (config.lockedChannels[channel.id]) continue; // déjà verrouillé avec !lock
            const state = readSendPermission(channel, everyone.id);
            if (state === false) continue; // déjà verrouillé par ailleurs : on n'y touche pas
            const locked = await channel.permissionOverwrites.edit(everyone, { SendMessages: false }).then(() => true, () => false);
            if (locked) {
                lock.channels[channel.id] = state;
                saveGuildConfig(guild.id);
            }
        }
        return true;
    } finally {
        locking.delete(guild.id);
    }
}

async function releaseLock(guild) {
    if (locking.has(guild.id)) {
        // Le verrouillage n'est pas fini d'être appliqué : on réessaie un peu plus tard.
        setTimeout(() => releaseLock(guild).catch(() => {}), 5000).unref();
        return;
    }
    const config = getGuildConfig(guild.id);
    const lock = config.raidLock;
    if (!lock) return;

    for (const [channelId, previous] of Object.entries(lock.channels)) {
        const channel = guild.channels.cache.get(channelId);
        if (!channel) continue;
        await channel.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: previous }).catch(() => {});
    }
    config.raidLock = null;
    saveGuildConfig(guild.id);
    clearLongTimeout(unlockTimers.get(guild.id));
    unlockTimers.delete(guild.id);
}

function scheduleUnlock(guildId) {
    const config = getGuildConfig(guildId);
    if (!config.raidLock) return;
    clearLongTimeout(unlockTimers.get(guildId));
    const delay = Math.max(0, config.raidLock.until - Date.now());
    unlockTimers.set(guildId, setLongTimeout(async () => {
        const guild = client.guilds.cache.get(guildId);
        if (guild) await releaseLock(guild).catch((error) => logger.error('antiraid', 'Déverrouillage impossible', error));
    }, delay));
}

// Au démarrage : reprend les verrouillages anti-raid interrompus par un redémarrage.
function resumeLocks() {
    for (const guild of client.guilds.cache.values()) {
        if (getGuildConfig(guild.id).raidLock) scheduleUnlock(guild.id);
    }
}

module.exports = { registerJoin, triggerLock, releaseLock, resumeLocks };
