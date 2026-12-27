'use strict';

const path = require('path');

// Le .env se trouve dans agarder/ (l'ancien emplacement, la racine du projet, reste accepté).
const ROOT_DIR = path.resolve(__dirname, '..');
require('dotenv').config({ path: [path.join(ROOT_DIR, 'agarder', '.env'), path.join(ROOT_DIR, '.env')] });

// Avant que les modules de stockage ne lisent quoi que ce soit : range les anciens fichiers dans agarder/.
if (!process.env.DATA_DIR) {
    const logger = require('./utils/logger');
    require('./storage/migrateLegacy').migrateLegacyData({
        rootDir: ROOT_DIR,
        dataDir: path.join(ROOT_DIR, 'agarder'),
        log: { info: (message) => logger.info('migration', message), warn: (message) => logger.warn('migration', message) },
    });
}

// Fichiers chiffrés (DATA_ENCRYPTION_KEY) : vérifiés avant toute lecture. Clé absente ou fausse : on s'arrête sans rien toucher.
try {
    const count = require('./storage/encryption').prepareStorage(process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT_DIR, 'agarder'));
    if (count > 0) require('./utils/logger').info('storage', `${count} fichier(s) de données chiffré(s)`);
} catch (error) {
    require('./utils/logger').error('storage', 'Démarrage refusé, aucun fichier modifié', error);
    process.exit(1);
}

const { Events } = require('discord.js');
const client = require('./client');
const { startWebServer } = require('./web/server');
const logger = require('./utils/logger');
const { flushAllGuildConfigs } = require('./storage/guildConfig');
const { flushGlobalData } = require('./storage/globalData');
const { flushSessions } = require('./services/voiceTracker');
const { sendCrashMessage } = require('./services/presence');

require('./events/ready');
require('./events/interactionCreate');
require('./events/messageCreate');
require('./events/memberEvents');
require('./events/auditTrail');
require('./events/voiceStateUpdate');
require('./events/reactionEvents');
require('./events/journalEvents');
require('./events/inviteEvents');
require('./events/guildCreate');

function saveEverything() {
    try {
        flushSessions();
        flushAllGuildConfigs();
        flushGlobalData();
    } catch (error) {
        logger.error('shutdown', 'Sauvegarde finale incomplète', error);
    }
}

async function shutdown(signal) {
    logger.info('shutdown', `${signal} reçu, arrêt en cours`);
    saveEverything();
    await client.destroy();
    process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// Sans écouteur, une erreur émise par le client Discord (réseau, WebSocket) ferait tomber tout le processus.
client.on(Events.Error, (error) => logger.error('discord', 'Erreur du client Discord', error));
client.on(Events.ShardError, (error, shardId) => logger.error('discord', `Erreur de connexion (shard ${shardId})`, error));
client.on(Events.Warn, (message) => logger.warn('discord', message));

// Une promesse rejetée non gérée est journalisée mais ne doit pas faire tomber le bot.
process.on('unhandledRejection', (reason) => {
    logger.error('process', 'Promesse rejetée non gérée', reason instanceof Error ? reason : new Error(String(reason)));
});

// Une exception non interceptée laisse le processus dans un état incertain : on sauvegarde,
// on prévient les salons de démarrage, puis on quitte pour laisser l'hébergeur redémarrer le bot.
process.on('uncaughtException', async (error) => {
    logger.error('process', 'Exception non interceptée', error);
    saveEverything();
    try {
        await Promise.race([sendCrashMessage(error), new Promise((resolve) => setTimeout(resolve, 3000))]);
    } finally {
        process.exit(1);
    }
});

const token = process.env.TOKEN || process.env.DISCORD_TOKEN;
if (!token) {
    logger.error('startup', 'TOKEN manquant : copie .env.example vers agarder/.env et renseigne le token du bot.');
    process.exit(1);
}
if (!require('./config').OWNER_ID) {
    logger.warn('startup', 'BOT_OWNER_ID absent du .env : personne ne peut utiliser k!setpro, k!viewserv ni l\'onglet Bot du tableau de bord.');
}

startWebServer();
client.login(token).catch((error) => {
    logger.error('startup', 'Connexion à Discord impossible', error);
    process.exit(1);
});
