'use strict';

const { Events } = require('discord.js');
const client = require('../client');
const { BOT_NAME, BOT_VERSION, jobs } = require('../config');
const logger = require('../utils/logger');
const { startJob } = require('../services/jobs');
const { ensureEmojis } = require('../services/emojis');
const { updatePresence, sendStartupMessage } = require('../services/presence');
const { syncReactionRoles } = require('../services/reactionRoles');
const { resumeGiveaways } = require('../services/giveaways');
const { resumePolls } = require('../services/polls');
const { resumeLocks } = require('../services/antiRaid');
const { initFromCache } = require('../services/voiceTracker');
const { checkBirthdays } = require('../services/birthdays');
const { checkTempRoles } = require('../services/tempRoles');
const { checkScheduledMessages } = require('../services/scheduledMessages');
const { awardVoiceXp } = require('../services/levels');
const { kickUnverifiedAll } = require('../services/verification');
const { reconcileAll, retryLobbies } = require('../services/tempVoice');
const { refreshPanel } = require('../interactions/tempVoice');
const { checkReminders } = require('../services/reminders');
const { checkTwitchLive } = require('../services/twitch');
const { checkYoutubeLive } = require('../services/youtube');
const { publishDueConfessions } = require('../services/confessions');
const { leaveIfBlacklisted } = require('./guildCreate');
const { updateAllDashboards } = require('../services/dashboard');
const { startBridge } = require('../services/bridge');
const { updateMemberCount, updateVoiceCount } = require('../services/counters');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { limits } = require('../config');
const { runRetention } = require('../services/privacy');
const { startInvites } = require('../services/invites');
const { syncAllAutoRoles } = require('../services/autoRoles');

// Purge des données qui ne servent plus (confessions anciennes, avertissements de salons supprimés...).
async function runMaintenance() {
    const now = Date.now();
    for (const guild of client.guilds.cache.values()) {
        const config = getGuildConfig(guild.id);
        let changed = false;
        for (const [id, confession] of Object.entries(config.confessions)) {
            if (now - confession.createdAt > limits.confessionRetentionMs) {
                delete config.confessions[id];
                changed = true;
            }
        }
        if (changed) saveGuildConfig(guild.id);
    }
    runRetention(now);
}

// Le bot n'utilise plus les commandes slash : celles qui sont encore enregistrées chez Discord
// (anciennes versions) sont supprimées pour ne plus apparaître dans la liste des commandes.
async function removeLegacySlashCommands() {
    const existing = await client.application.commands.fetch();
    if (existing.size === 0) return;
    await client.application.commands.set([]);
    logger.info('commands', `${existing.size} ancienne(s) commande(s) slash supprimée(s)`);
}

client.once(Events.ClientReady, async () => {
    logger.info('bot', `${BOT_NAME} v${BOT_VERSION} connecté en tant que ${client.user.tag} (${client.guilds.cache.size} serveur(s))`);

    updatePresence();
    await ensureEmojis(client);

    try {
        await removeLegacySlashCommands();
    } catch (error) {
        logger.error('commands', 'Suppression des anciennes commandes slash impossible', error);
    }

    initFromCache();
    resumeLocks();
    resumePolls();
    await resumeGiveaways().catch((error) => logger.error('giveaway', 'Reprise impossible', error));

    for (const guild of client.guilds.cache.values()) {
        updateMemberCount(guild);
        updateVoiceCount(guild);
        startInvites(guild);
    }

    startJob({ name: 'presence', intervalMs: jobs.presence, run: updatePresence, initialDelayMs: jobs.presence });
    startJob({ name: 'birthdays', intervalMs: jobs.birthdays, run: checkBirthdays, initialDelayMs: 10_000 });
    startJob({ name: 'tempRoles', intervalMs: jobs.tempRoles, run: checkTempRoles, initialDelayMs: 15_000 });
    startJob({ name: 'autoRoles', intervalMs: jobs.autoRoles, run: syncAllAutoRoles, initialDelayMs: 30_000 });
    startJob({ name: 'scheduledMessages', intervalMs: jobs.scheduledMessages, run: checkScheduledMessages, initialDelayMs: 20_000 });
    startJob({ name: 'reminders', intervalMs: jobs.reminders, run: checkReminders, initialDelayMs: 5_000 });
    startJob({ name: 'twitch', intervalMs: jobs.twitch, run: checkTwitchLive, initialDelayMs: 10_000 });
    for (const guild of [...client.guilds.cache.values()]) await leaveIfBlacklisted(guild);
    startJob({ name: 'confessions', intervalMs: jobs.confessions, run: publishDueConfessions, initialDelayMs: 10_000 });
    startJob({ name: 'youtube', intervalMs: jobs.youtube, run: checkYoutubeLive, initialDelayMs: 12_000 });
    startJob({ name: 'dashboard', intervalMs: jobs.dashboard, run: updateAllDashboards, initialDelayMs: 30_000 });
    startBridge();
    startJob({ name: 'voiceXp', intervalMs: jobs.voiceXp, run: awardVoiceXp, initialDelayMs: 45_000 });
    startJob({
        name: 'tempVoice', intervalMs: jobs.tempVoice, initialDelayMs: 10_000,
        run: () => reconcileAll(client.guilds.cache.values(), refreshPanel),
    });
    // Sans attendre la fin : un serveur ralenti par Discord ne retarde pas les autres.
    startJob({ name: 'tempVoiceRetry', intervalMs: jobs.tempVoiceRetry, initialDelayMs: 10_000, run: () => { retryLobbies(client.guilds.cache.values(), refreshPanel); } });
    startJob({ name: 'verification', intervalMs: jobs.verification, run: kickUnverifiedAll, initialDelayMs: 90_000 });
    startJob({ name: 'maintenance', intervalMs: jobs.maintenance, run: runMaintenance, initialDelayMs: 60_000 });

    setTimeout(() => {
        syncReactionRoles().catch((error) => logger.error('reactionrole', 'Synchronisation impossible', error));
        sendStartupMessage().catch((error) => logger.error('startup', 'Message de démarrage impossible', error));
    }, 3000);
});

client.on(Events.GuildCreate, updatePresence);
client.on(Events.GuildDelete, updatePresence);
