'use strict';

const { EmbedBuilder, ActivityType } = require('discord.js');
const client = require('../client');
const { BOT_NAME, BOT_VERSION, TIMEZONE } = require('../config');
const { COLORS } = require('../utils/embeds');
const logger = require('../utils/logger');
const { describeError } = require('../utils/errorCodes');
const { getGuildConfig } = require('../storage/guildConfig');
const { getPrefix } = require('../prefix/prefixes');
const { getBridge } = require('./bridge');

function updatePresence() {
    const count = client.guilds.cache.size;
    client.user.setPresence({
        status: 'online',
        activities: [{ name: `${count} serveur${count > 1 ? 's' : ''}`, type: ActivityType.Watching }],
    });
}

function formatNow() {
    return new Date().toLocaleString('fr-FR', { timeZone: TIMEZONE });
}

// Appel réel au site (signé) : « connecté » veut dire que l'adresse ET le secret sont bons.
async function siteStatus() {
    const bridge = getBridge();
    if (!bridge) return 'non relié';
    try {
        await bridge.api.call('ping', {}, { timeoutMs: 8000 });
        return 'connecté';
    } catch (error) {
        logger.warn('startup', 'Le site ne répond pas', error);
        return `non connecté. ${describeError(error)}`;
    }
}

async function sendStartupMessage() {
    let sent = false;
    const site = await siteStatus();
    for (const guild of client.guilds.cache.values()) {
        const config = getGuildConfig(guild.id);
        const channel = config.startupChannelId && guild.channels.cache.get(config.startupChannelId);
        if (!channel) continue;
        sent = true;

        await channel.send({ embeds: [
            new EmbedBuilder()
                .setTitle(`${BOT_NAME} est en ligne`)
                .setDescription(
                    'Le bot a démarré avec succès.\n' +
                    `**Version :** ${BOT_VERSION}\n` +
                    `**Site :** ${site}\n` +
                    `**Heure :** ${formatNow()}\n` +
                    `**Ping :** ${client.ws.ping} ms` +
                    (config.isPro ? '\n**Version Pro activée sur ce serveur**' : '')
                )
                .setColor(config.isPro ? COLORS.gold : '#00FF88')
                .setThumbnail(client.user.displayAvatarURL())
                .setFooter({ text: `Utilise ${getPrefix(guild.id)}help pour voir toutes les commandes` })
                .setTimestamp(),
        ] }).catch((error) => logger.warn('startup', `Message de démarrage impossible (${guild.name})`, error));
    }
    if (!sent) logger.info('startup', 'Aucun salon de démarrage configuré (voir k!setstartup).');
}

// Prévient les salons de démarrage configurés qu'une erreur fatale a arrêté le bot.
async function sendCrashMessage(error) {
    const details = (error?.stack || error?.message || String(error) || 'Erreur inconnue').slice(0, 1000);
    const fence = '```';
    for (const guild of client.guilds.cache.values()) {
        const { startupChannelId } = getGuildConfig(guild.id);
        const channel = startupChannelId && guild.channels.cache.get(startupChannelId);
        if (!channel) continue;

        await channel.send({ embeds: [
            new EmbedBuilder()
                .setTitle(`${BOT_NAME} a rencontré une erreur fatale`)
                .setDescription(`${describeError(error)} Le bot va redémarrer.\n**Version :** ${BOT_VERSION}\n**Heure :** ${formatNow()}\n\n${fence}\n${details}\n${fence}`)
                .setColor(COLORS.danger)
                .setTimestamp(),
        ] }).catch(() => {});
    }
}

module.exports = { updatePresence, siteStatus, sendStartupMessage, sendCrashMessage };
