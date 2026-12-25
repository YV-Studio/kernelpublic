'use strict';

const client = require('../client');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const logger = require('../utils/logger');

const UNKNOWN_MEMBER = 10007;
const UNKNOWN_ROLE = 10011;
const MAX_ATTEMPTS = 5;

async function checkTempRoles() {
    const now = Date.now();
    for (const guild of client.guilds.cache.values()) {
        const config = getGuildConfig(guild.id);
        if (config.tempRoles.length === 0) continue;

        const remaining = [];
        for (const entry of config.tempRoles) {
            if (now < entry.expiresAt) {
                remaining.push(entry);
                continue;
            }
            try {
                const member = await guild.members.fetch(entry.userId);
                await member.roles.remove(entry.roleId);
            } catch (error) {
                const permanent = error.code === UNKNOWN_MEMBER || error.code === UNKNOWN_ROLE;
                entry.attempts = (entry.attempts || 0) + 1;
                if (!permanent && entry.attempts < MAX_ATTEMPTS) {
                    logger.warn('temprole', `Retrait du rôle ${entry.roleId} impossible (tentative ${entry.attempts})`, error);
                    remaining.push(entry);
                }
            }
        }
        if (remaining.length !== config.tempRoles.length || remaining.some((e) => e.attempts)) {
            config.tempRoles = remaining;
            saveGuildConfig(guild.id);
        }
    }
}

module.exports = { checkTempRoles };
