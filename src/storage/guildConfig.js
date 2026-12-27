'use strict';

const fs = require('fs');
const path = require('path');
const { paths, time } = require('../config');
const logger = require('../utils/logger');
const { writeFileAtomic, readJsonSafe } = require('./atomicFile');

const SAVE_DEBOUNCE_MS = 500;
const BACKUP_INTERVAL_MS = time.HOUR;

fs.mkdirSync(paths.guildData, { recursive: true });

// Configuration par défaut d'un serveur. Chaque serveur possède son propre fichier
// guild_data/<guildId>.json : les données ne sont jamais partagées entre serveurs.
function defaultGuildConfig() {
    return {
        isPro: false,

        // Salons et rôles configurés
        autoRoleIds: [],
        voiceCounterChannelId: null,
        voiceCounterExcludedRoleId: null,
        goalChannelId: null,
        suggestionChannelId: null,
        birthdayChannelId: null,
        logChannelId: null,
        startupChannelId: null,
        bugReportChannelId: null,
        confessionChannelId: null,
        dashboardChannelId: null,
        dashboardMessageId: null,

        // Statistiques membres
        messageCount: {},
        voiceTime: {},
        warnings: {},
        birthdays: {},
        birthdayNotified: {},
        leftMembers: {}, // userId -> date de départ : son activité est supprimée 90 jours plus tard (services/privacy.js)

        dailyStats: {}, // 'AAAA-MM-JJ' -> { joins, leaves, messages } : totaux, 90 jours (services/dailyStats.js)

        // Suivi des invitations : k!invitations. joins : membre présent -> personne qui l'a invité
        invites: { enabled: false, channelId: null, joins: {} },

        // Modération
        prefix: null, // préfixe des commandes (null = préfixe par défaut)
        // Règlement du serveur (k!reglement) : texte modifiable, bouton "Accepter", rôle donné à l'acceptation
        rules: {
            title: 'Règlement',
            text: [
                'Merci de lire et d\'accepter le règlement du serveur.',
                '',
                '**Règles du serveur**',
                'Respecte tous les membres : pas d\'insulte, de harcèlement ni de discrimination.',
                'Pas de spam, de flood ni de publicité sans l\'accord du staff.',
                'Utilise les salons appropriés pour chaque type de message.',
                'Pas de contenu choquant, illégal ou inapproprié.',
                'Respecte les décisions du staff.',
                'Amuse-toi, mais avec bon sens.',
            ].join('\n'),
            confirmation: 'En cliquant sur le bouton ci-dessous, vous confirmez avoir lu et accepté ce règlement.',
            buttonLabel: 'Accepter le règlement',
            roleId: null,
            channelId: null,
            messageId: null,
        },
        commandRoleIds: [],
        setupPanel: { channelId: null, messageId: null, postedAt: 0 }, // dernier panneau de configuration publié
        bannedWords: [],
        linkWhitelist: [],
        linkWhitelistRoles: [],
        antiSpam: true,
        casesCount: 0,
        modLogs: [],
        escalation: [],   // paliers automatiques : [{ warns: 3, action: 'mute', minutes: 60 }]
        warnExpireDays: 0, // 0 = les avertissements n'expirent jamais
        auditLog: [],     // changements de configuration faits par le staff
        lockedChannels: {},
        tempRoles: [],

        // Anti-raid (Pro)
        antiRaid: { enabled: false, joinThreshold: 5, joinWindowSec: 10, lockMinutes: 10 },
        raidLock: null,
        autoModKeywords: [],
        autoModStrikes: {},

        // Alertes Twitch (Pro)
        twitchAlertChannelId: null,
        twitchUsername: null,
        twitchCustomTitle: null,
        twitchCustomMessage: null,
        twitchAlertPing: 'none',
        twitchLive: false,

        // Alertes YouTube (Pro)
        youtubeChannelId: null,
        youtubeChannelName: null,
        youtubeAlertChannelId: null,
        youtubeAlertPing: 'none',
        youtubeLive: false,
        youtubeLastVideoId: null,
        youtubeCustomTitle: null,
        youtubeCustomMessage: null,

        // Rôles
        reactionRoles: {},
        reactionRoleChannels: {},

        // Communauté
        confessions: {},
        pendingConfessions: [], // confessions et réponses en attente de leur délai de publication
        suggestionVotes: {},
        polls: [],
        giveaways: [],
        reminders: [],
        scheduledMessages: [],

        // Économie et Route de l'Infini
        coins: {},
        lastDaily: {},
        routeChannelId: null,
        routeState: { count: 0, lastUserId: null, record: 0 },
        routeProgress: {},
        routePaliers: [],

        // Personnalisation et niveaux (Pro)
        embedColor: null,
        welcomeChannelId: null,
        welcomeMessage: null,
        goodbyeChannelId: null,
        goodbyeMessage: null,
        levelsEnabled: true,  // false : plus d'XP, de messages de niveau ni de récompenses (les XP déjà gagnés sont gardés)
        levelMessages: true,  // false : les niveaux continuent mais le bot n'annonce plus les montées de niveau
        levelXp: {},
        levelRoles: {},
        lastLevelMessageXp: {},
        levelVoiceXp: false,   // true : XP en vocal (1 fois par minute, seulement à plusieurs, ni sourd ni salon AFK)
        levelMultipliers: {},  // { roleId: 1.5 } : le meilleur multiplicateur parmi les rôles du membre s'applique
        levelNoXpChannels: [], // salons (ou catégories) où l'on ne gagne pas d'XP
        levelNoXpRoles: [],    // rôles qui ne gagnent pas d'XP

        // Vocaux temporaires : k!vocal
        tempVoice: {
            lobbyId: null, categoryId: null, rooms: {}, profiles: {},
            // Pro : options du salon de création principal, et autres salons de création (id -> { categoryId, template, limit, roleId })
            template: null,       // modèle de nom, {pseudo} = nom du membre
            defaultLimit: 0,      // places par défaut (0 = illimité)
            creatorRoleId: null,  // si défini, seuls les membres avec ce rôle peuvent créer un vocal
            lobbies: {},
        },

        // Starboard (Pro) : k!starboard
        starboard: { enabled: false, channelId: null, threshold: 3, posts: {} }, // posts : idMessage -> { postId, count }

        // Journal avancé (Pro) : k!journal
        journal: { channelId: null, messages: false, voice: false, roles: false },

        // Anti-abus (Pro) : k!antiabus
        abuse: {
            mentions: { enabled: false, max: 5 },
            caps: { enabled: false, percent: 70, minLength: 15 },
            emojis: { enabled: false, max: 10 },
            ghostPing: false,
        },

        // Tickets (Pro) : k!ticket
        tickets: {
            categoryId: null,   // catégorie où les salons de ticket sont créés
            staffRoleId: null,  // rôle qui voit et gère tous les tickets
            logChannelId: null, // salon où part la transcription à la fermeture
            maxPerUser: 1,
            counter: 0,
            open: {},           // channelId -> { userId, number, openedAt }
        },

        // Vérification des nouveaux membres (Pro) : k!verification
        verification: {
            enabled: false,
            roleId: null,         // rôle donné une fois vérifié
            mode: 'bouton',       // 'bouton' ou 'question'
            question: null,
            answer: null,
            minAccountDays: 0,    // 0 = pas d'âge minimum du compte
            kickAfterHours: 0,    // 0 = jamais ; sinon expulsion des membres non vérifiés arrivés APRÈS l'activation
            enabledAt: 0,
            install: null,        // { everyoneHadView, channelId, at } une fois « k!verification installer » fait
        },
    };
}

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Complète une configuration chargée depuis le disque : ajoute les champs introduits dans
// les versions plus récentes et corrige les types invalides. Retourne true si elle a été modifiée.
function normalizeConfig(config, defaults = defaultGuildConfig()) {
    let changed = false;
    for (const [key, defaultValue] of Object.entries(defaults)) {
        if (!(key in config)) {
            config[key] = defaultValue;
            changed = true;
        } else if (Array.isArray(defaultValue) && !Array.isArray(config[key])) {
            config[key] = defaultValue;
            changed = true;
        } else if (isPlainObject(defaultValue) && !isPlainObject(config[key])) {
            config[key] = defaultValue;
            changed = true;
        } else if (isPlainObject(defaultValue) && Object.keys(defaultValue).length > 0) {
            if (normalizeConfig(config[key], defaultValue)) changed = true;
        }
    }
    return changed;
}

const cache = new Map();           // guildId -> configuration en mémoire
const dirty = new Set();           // guildIds dont la configuration doit être écrite
const saveTimers = new Map();      // guildId -> timer de sauvegarde différée
const lastBackupAt = new Map();    // guildId -> date de la dernière copie de sécurité

function configPath(guildId) {
    return path.join(paths.guildData, `${guildId}.json`);
}

function getGuildConfig(guildId) {
    if (cache.has(guildId)) return cache.get(guildId);

    const loaded = readJsonSafe(configPath(guildId), () => ({}), (error, quarantinePath) => {
        logger.error('storage', `Configuration illisible pour ${guildId}, mise de côté dans ${path.basename(quarantinePath)}`, error);
    });
    const config = isPlainObject(loaded) ? loaded : {};
    const changed = normalizeConfig(config);

    cache.set(guildId, config);
    if (changed) saveGuildConfig(guildId);
    return config;
}

function backupBeforeWrite(guildId, filePath) {
    const now = Date.now();
    if (now - (lastBackupAt.get(guildId) || 0) < BACKUP_INTERVAL_MS) return;
    lastBackupAt.set(guildId, now);
    if (fs.existsSync(filePath)) {
        try {
            fs.copyFileSync(filePath, `${filePath}.bak`);
        } catch (error) {
            logger.warn('storage', `Copie de sécurité impossible pour ${guildId}`, error);
        }
    }
}

function persist(guildId) {
    const config = cache.get(guildId);
    if (!config) return;
    const filePath = configPath(guildId);
    try {
        backupBeforeWrite(guildId, filePath);
        writeFileAtomic(filePath, JSON.stringify(config, null, 2));
        dirty.delete(guildId);
    } catch (error) {
        logger.error('storage', `Sauvegarde impossible pour ${guildId}`, error);
    }
}

// Planifie une sauvegarde : les écritures rapprochées sont regroupées sur 500 ms.
function saveGuildConfig(guildId) {
    if (!cache.has(guildId)) return;
    dirty.add(guildId);
    if (saveTimers.has(guildId)) return;
    saveTimers.set(guildId, setTimeout(() => {
        saveTimers.delete(guildId);
        persist(guildId);
    }, SAVE_DEBOUNCE_MS));
}

// Serveurs qui ont des données, en mémoire ou sur le disque (y compris ceux que le bot a quittés).
function listStoredGuildIds() {
    const stored = fs.readdirSync(paths.guildData).map((name) => /^([A-Za-z0-9_-]+)\.json$/.exec(name)?.[1]).filter(Boolean);
    return [...new Set([...cache.keys(), ...stored])];
}

// Après une suppression de données : écrit tout de suite et supprime la copie .bak, qui contient encore les anciennes données.
function rewriteWithoutBackup(guildId) {
    clearTimeout(saveTimers.get(guildId));
    saveTimers.delete(guildId);
    lastBackupAt.set(guildId, Date.now()); // persist() ne recopie pas l'ancien fichier
    dirty.add(guildId);
    persist(guildId);
    fs.rmSync(`${configPath(guildId)}.bak`, { force: true });
}

// Supprime toutes les données d'un serveur : fichier, copie de sécurité et fichiers mis de côté.
function deleteGuildConfig(guildId) {
    clearTimeout(saveTimers.get(guildId));
    saveTimers.delete(guildId);
    dirty.delete(guildId);
    cache.delete(guildId);
    lastBackupAt.delete(guildId);
    for (const name of fs.readdirSync(paths.guildData)) {
        if (name === `${guildId}.json` || name.startsWith(`${guildId}.json.`)) fs.rmSync(path.join(paths.guildData, name), { force: true });
    }
}

// Marque une configuration comme modifiée sans planifier d'écriture immédiate. Réservé aux données
// très fréquemment modifiées (compteurs de messages, XP) : elles sont écrites par le flush périodique.
function touchGuildConfig(guildId) {
    if (cache.has(guildId)) dirty.add(guildId);
}

// Écrit immédiatement toutes les configurations en attente (arrêt du processus).
function flushAllGuildConfigs() {
    for (const timer of saveTimers.values()) clearTimeout(timer);
    saveTimers.clear();
    for (const guildId of [...dirty]) persist(guildId);
}

// Filet de sécurité : écrit périodiquement les configurations modifiées via touchGuildConfig.
setInterval(() => {
    for (const guildId of [...dirty]) {
        if (!saveTimers.has(guildId)) persist(guildId);
    }
}, 60 * 1000).unref();

module.exports = {
    defaultGuildConfig, getGuildConfig, saveGuildConfig, touchGuildConfig, flushAllGuildConfigs,
    listStoredGuildIds, rewriteWithoutBackup, deleteGuildConfig,
};
