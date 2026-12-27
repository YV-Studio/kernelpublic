'use strict';

// Totaux par jour et par serveur (arrivées, départs, messages) : des nombres seulement, aucun identifiant de membre.

const { TIMEZONE, time } = require('../config');

const KEEP_DAYS = 90;
const formatter = new Intl.DateTimeFormat('sv-SE', { timeZone: TIMEZONE }); // sv-SE donne AAAA-MM-JJ
const dayOf = (at = Date.now()) => formatter.format(at);

function countDaily(config, key) {
    const today = dayOf();
    config.dailyStats[today] ||= { joins: 0, leaves: 0, messages: 0 };
    config.dailyStats[today][key] += 1;
}

// Les `days` derniers jours, du plus ancien au plus récent. Commence au premier jour compté : avant, on ne sait rien.
function dailySeries(config, days = 30, now = Date.now()) {
    const first = Object.keys(config.dailyStats).sort()[0];
    const today = dayOf(now);
    const series = [];
    for (let back = days - 1; back >= 0; back--) {
        const day = new Date(Date.parse(today) - back * time.DAY).toISOString().slice(0, 10);
        if (first && day >= first) series.push({ day, joins: 0, leaves: 0, messages: 0, ...config.dailyStats[day] });
    }
    return series;
}

function pruneDaily(config, now = Date.now()) {
    const oldest = dayOf(now - KEEP_DAYS * time.DAY);
    const expired = Object.keys(config.dailyStats).filter((day) => day < oldest);
    for (const day of expired) delete config.dailyStats[day];
    return expired.length > 0;
}

module.exports = { countDaily, dailySeries, pruneDaily, dayOf };
