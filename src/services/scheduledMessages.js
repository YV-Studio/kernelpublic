'use strict';

const client = require('../client');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

// Les messages programmés sont rédigés par des administrateurs : toutes les mentions sont autorisées.
const ADMIN_MENTIONS = { parse: ['users', 'roles', 'everyone'] };

async function checkScheduledMessages() {
    for (const guild of client.guilds.cache.values()) {
        const config = getGuildConfig(guild.id);
        if (!config.isPro || config.scheduledMessages.length === 0) continue;

        let changed = false;
        for (const scheduled of config.scheduledMessages) {
            if (Date.now() < scheduled.nextRun) continue;
            const channel = guild.channels.cache.get(scheduled.channelId);
            if (channel?.isTextBased()) {
                await channel.send({ content: scheduled.message, allowedMentions: ADMIN_MENTIONS }).catch(() => {});
            }
            scheduled.nextRun = Date.now() + scheduled.intervalMinutes * 60 * 1000;
            changed = true;
        }
        if (changed) saveGuildConfig(guild.id);
    }
}

module.exports = { checkScheduledMessages };
