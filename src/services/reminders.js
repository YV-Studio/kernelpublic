'use strict';

const crypto = require('crypto');
const client = require('../client');
const { limits } = require('../config');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { globalData, saveGlobalData } = require('../storage/globalData');
const logger = require('../utils/logger');

// Rappels demandés en message privé au bot : pas de serveur, ils sont rangés avec les données globales.
function dmReminders() {
    if (!Array.isArray(globalData.dmReminders)) globalData.dmReminders = [];
    return globalData.dmReminders;
}

// Retourne l'identifiant du rappel, ou null si le membre a atteint sa limite de rappels actifs.
// guildId vide : rappel demandé en message privé.
function addReminder(guildId, { userId, channelId, message, dueAt }) {
    if (!guildId) {
        const list = dmReminders();
        if (list.filter((reminder) => reminder.userId === userId).length >= limits.remindersPerUser) return null;
        const id = crypto.randomBytes(4).toString('hex');
        list.push({ id, userId, message, dueAt });
        saveGlobalData();
        return id;
    }
    const config = getGuildConfig(guildId);
    const active = config.reminders.filter((reminder) => reminder.userId === userId).length;
    if (active >= limits.remindersPerUser) return null;

    const id = crypto.randomBytes(4).toString('hex');
    config.reminders.push({ id, userId, channelId, message, dueAt });
    saveGuildConfig(guildId);
    return id;
}

async function deliver(guild, reminder) {
    const user = await client.users.fetch(reminder.userId).catch(() => null);
    if (!user) return;

    const delivered = await user.send(
        `**Rappel**\n\n> ${reminder.message}\n\n*(Programmé sur **${guild.name}**)*`
    ).then(() => true, () => false);
    if (delivered) return;

    // Messages privés fermés : on prévient dans le salon d'origine, sans autoriser d'autre mention.
    const channel = guild.channels.cache.get(reminder.channelId);
    if (!channel?.isTextBased()) return;
    const notice = await channel.send({
        content: `${user}, voici ton rappel : ${reminder.message}`,
        allowedMentions: { users: [user.id] },
    }).catch(() => null);
    if (notice) setTimeout(() => notice.delete().catch(() => {}), 30_000);
}

async function deliverPrivate(reminder) {
    const user = await client.users.fetch(reminder.userId).catch(() => null);
    // Messages privés fermés : il n'y a aucun salon où prévenir, le rappel est abandonné.
    await user?.send(`**Rappel**\n\n> ${reminder.message}\n\n*(Programmé en message privé)*`).catch(() => {});
}

async function checkPrivateReminders(now) {
    const list = dmReminders();
    const due = list.filter((reminder) => reminder.dueAt <= now);
    if (due.length === 0) return;
    globalData.dmReminders = list.filter((reminder) => reminder.dueAt > now);
    saveGlobalData();
    for (const reminder of due) {
        await deliverPrivate(reminder).catch((error) => logger.warn('reminder', `Envoi du rappel ${reminder.id} impossible`, error));
    }
}

async function checkReminders() {
    const now = Date.now();
    await checkPrivateReminders(now);
    for (const guild of client.guilds.cache.values()) {
        const config = getGuildConfig(guild.id);
        const due = config.reminders.filter((reminder) => reminder.dueAt <= now);
        if (due.length === 0) continue;

        config.reminders = config.reminders.filter((reminder) => reminder.dueAt > now);
        saveGuildConfig(guild.id);
        for (const reminder of due) {
            await deliver(guild, reminder).catch((error) => logger.warn('reminder', `Envoi du rappel ${reminder.id} impossible`, error));
        }
    }
}

module.exports = { addReminder, checkReminders };
