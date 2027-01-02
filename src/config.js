'use strict';

const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
// Tout ce qui doit survivre à une mise à jour (.env, données des serveurs, sauvegardes) vit dans "agarder".
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT_DIR, 'agarder');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

module.exports = {
    BOT_NAME: 'Kernel',
    BOT_VERSION: '1.28.2',
    // Doit venir uniquement du .env : aucun identifiant personnel codé en dur dans le code source.
    OWNER_ID: process.env.BOT_OWNER_ID || null,
    TIMEZONE: process.env.BOT_TIMEZONE || 'Europe/Paris',
    // Préfixe unique de toutes les commandes (le bot n'utilise plus les commandes slash).
    PREFIX: 'k!', // préfixe par défaut ; chaque serveur peut le changer avec k!prefixe

    paths: {
        rootDir: ROOT_DIR,
        guildData: path.join(DATA_DIR, 'guild_data'),
        globalData: path.join(DATA_DIR, 'global_data.json'),
        depopBackups: path.join(DATA_DIR, 'depop_backups'),
    },

    time: { MINUTE, HOUR, DAY },

    // Intervalles des tâches de fond.
    // Confessions anonymes : délai aléatoire avant publication (on ne devine pas l'auteur à l'heure), quelques textes en attente par membre.
    confessions: {
        delayMinMs: 2 * MINUTE, delayMaxMs: 10 * MINUTE,
        replyDelayMinMs: 30_000, replyDelayMaxMs: 3 * MINUTE,
        maxPendingPerAuthor: 3,
    },
    jobs: {
        birthdays: HOUR,
        twitch: 5 * MINUTE,
        youtube: 5 * MINUTE,        // 2 unités de quota par vérification : 576 par jour et par chaîne
        tempRoles: 20_000,          // retrait des rôles temporaires à 20 secondes près
        autoRoles: 10 * MINUTE,     // rattrapage des membres sans leurs auto-rôles
        confessions: 15_000,        // publication des confessions après leur délai
        dashboard: 10 * MINUTE,
        scheduledMessages: 5 * MINUTE,
        reminders: 30 * 1000,
        presence: 10 * MINUTE,
        voiceXp: MINUTE,
        tempVoice: MINUTE,
        tempVoiceRetry: 5_000,      // membres restés coincés dans un salon de création
        verification: 10 * MINUTE,
        maintenance: DAY,
    },

    // Limite de débit des commandes, par membre : au-delà de `threshold` commandes en `windowMs`,
    // ce membre (et lui seul) est bloqué `durationMs`. Les administrateurs et les rôles !permall sont exemptés.
    overload: {
        windowMs: 5000,
        threshold: 6,
        durationMs: 30 * 1000,
        exemptCommands: ['help'],
    },

    antiSpam: {
        windowMs: 5000,
        maxMessages: 5,
        floodWindowMs: 2000,
        floodMaxIdentical: 3,
        episodeMs: 30_000,              // une série de spam : les messages suivants sont supprimés sans bruit
        escalateWindowMs: 10 * 60_000,  // récidive comptée sur 10 minutes
        muteMinutes: [5, 30],           // 2e série : 5 min de timeout, 3e série et plus : 30 min
    },

    tempVoice: {
        renameWaitMs: 3_000,      // attente maximale d'un changement de nom avant de continuer en arrière-plan
        createCooldownMs: 4_000,  // délai entre deux créations d'un membre ; plus court que tempVoiceRetry, sinon une reprise sur deux est sautée
        maxRooms: 50,             // vocaux temporaires ouverts en même temps par serveur
        maxExtraLobbies: 5,       // salons de création supplémentaires (Pro)
    },
    levels: {
        cooldownMs: MINUTE,
        minXp: 10,
        maxXp: 20,
        voiceXpPerMinute: 6,
        maxMultiplier: 5,
    },

    economy: {
        startingBalance: 100,
        coinsPerConfessionLike: 5,
        dailyMin: 30,
        dailyMax: 60,
        dailyCooldownMs: DAY,
    },

    limits: {
        autoRoles: 10,
        modLogs: 500,
        auditLog: 200,
        autoModStrikeMs: 30 * DAY,
        maxEscalationSteps: 10,
        endedGiveaways: 25,
        suggestionVotes: 300,
        confessionRetentionMs: 60 * DAY,
        remindersPerUser: 10,
        commandRoles: 10,
    },
};
