'use strict';

const { EmbedBuilder } = require('discord.js');
const client = require('../client');
const { TIMEZONE } = require('../config');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

function isLeapYear(year) {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

// Date du jour dans le fuseau configuré (et non celui du serveur qui héberge le bot).
function getToday() {
    const parts = new Intl.DateTimeFormat('fr-FR', {
        timeZone: TIMEZONE, day: '2-digit', month: '2-digit', year: 'numeric',
    }).formatToParts(new Date());
    const pick = (type) => parts.find((part) => part.type === type).value;
    return { day: pick('day'), month: pick('month'), year: Number(pick('year')) };
}

// Valide une date JJ/MM (le 29/02 est accepté).
function parseBirthday(value) {
    const match = /^(\d{2})\/(\d{2})$/.exec(value);
    if (!match) return null;
    const day = Number(match[1]);
    const month = Number(match[2]);
    if (month < 1 || month > 12 || day < 1) return null;
    const daysInMonth = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
    return day <= daysInMonth ? `${match[1]}/${match[2]}` : null;
}

async function checkBirthdays() {
    const today = getToday();
    const todayKey = `${today.day}/${today.month}`;
    // Les personnes nées un 29/02 sont fêtées le 28/02 les années non bissextiles.
    const isLeapDayFallback = todayKey === '28/02' && !isLeapYear(today.year);

    for (const guild of client.guilds.cache.values()) {
        const config = getGuildConfig(guild.id);
        const channel = config.birthdayChannelId && guild.channels.cache.get(config.birthdayChannelId);
        if (!channel) continue;

        const yearPrefix = `${today.year}-`;
        let changed = false;
        for (const key of Object.keys(config.birthdayNotified)) {
            if (!key.startsWith(yearPrefix)) {
                delete config.birthdayNotified[key];
                changed = true;
            }
        }

        for (const [userId, date] of Object.entries(config.birthdays)) {
            const isToday = date === todayKey || (isLeapDayFallback && date === '29/02');
            const notifiedKey = `${yearPrefix}${userId}`;
            if (!isToday || config.birthdayNotified[notifiedKey]) continue;

            const member = await guild.members.fetch(userId).catch(() => null);
            if (!member) continue;

            await channel.send({ embeds: [
                new EmbedBuilder()
                    .setTitle('Joyeux anniversaire !')
                    .setDescription(`Toute la communauté souhaite un très joyeux anniversaire à ${member}.`)
                    .setColor('#FF69B4')
                    .setTimestamp(),
            ] }).catch(() => {});
            config.birthdayNotified[notifiedKey] = true;
            changed = true;
        }
        if (changed) saveGuildConfig(guild.id);
    }
}

module.exports = { parseBirthday, checkBirthdays };
