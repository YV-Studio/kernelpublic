'use strict';

const { time } = require('../config');
const logger = require('./logger');

const cache = new Map(); // guildId -> { at, humans, bots }

// Compte les humains et les bots d'un serveur. Le fetch complet des membres est coûteux
// (limité par l'API) : le résultat est donc mis en cache.
async function getMemberBreakdown(guild, maxAgeMs = 10 * time.MINUTE) {
    const cached = cache.get(guild.id);
    if (cached && Date.now() - cached.at < maxAgeMs) return cached;

    let members = guild.members.cache;
    try {
        members = await guild.members.fetch();
    } catch (error) {
        logger.warn('members', `Fetch des membres impossible pour ${guild.name}, utilisation du cache`, error);
    }

    const bots = members.filter((member) => member.user.bot).size;
    const result = { at: Date.now(), humans: Math.max(0, guild.memberCount - bots), bots };
    cache.set(guild.id, result);
    return result;
}

module.exports = { getMemberBreakdown };
