'use strict';

// Arrivée du bot sur un serveur : envoi automatique du panneau de configuration dans le premier salon utilisable.

const { Events } = require('discord.js');
const client = require('../client');
const logger = require('../utils/logger');
const { PREFIX } = require('../config');
const { getGuildConfig } = require('../storage/guildConfig');
const { isGuildBlacklisted } = require('../services/blacklist');
const { postSetupPanel, REPOST_DELAY_MS } = require('../services/setupPanel');

// Serveur blacklisté par le propriétaire du bot : le bot repart aussitôt (et à chaque démarrage, voir ready.js).
async function leaveIfBlacklisted(guild) {
    if (!isGuildBlacklisted(guild.id)) return false;
    logger.info('owner', `Serveur blacklisté "${guild.name}" (${guild.id}) : le bot le quitte`);
    await guild.leave().catch((error) => logger.warn('owner', `Impossible de quitter ${guild.name}`, error));
    return true;
}

async function onGuildCreate(guild) {
    if (await leaveIfBlacklisted(guild)) return;

    // Évite un doublon si l'événement est reçu deux fois de suite (reconnexion).
    const { setupPanel } = getGuildConfig(guild.id);
    if (setupPanel.postedAt && Date.now() - setupPanel.postedAt < REPOST_DELAY_MS) return;

    // `guild.members.me` peut ne pas encore être en cache à l'arrivée.
    if (!guild.members.me) await guild.members.fetchMe().catch(() => null);

    const sent = await postSetupPanel(guild);
    if (sent) {
        logger.info('setup', `Panneau de configuration envoyé sur "${guild.name}"`);
        return;
    }

    // Aucun salon utilisable : on prévient le propriétaire en message privé.
    logger.warn('setup', `Aucun salon utilisable pour le panneau sur "${guild.name}"`);
    const owner = await guild.fetchOwner().catch(() => null);
    await owner?.send(
        `Merci d'avoir ajouté ${client.user.username} sur **${guild.name}** ! Je ne peux écrire dans aucun salon. ` +
        'Donne-moi les permissions « Voir le salon », « Envoyer des messages » et « Intégrer des liens » dans un salon, ' +
        `puis écris \`${PREFIX}panneau\` dedans pour afficher le panneau de configuration.`
    ).catch(() => {});
}

client.on(Events.GuildCreate, (guild) => {
    onGuildCreate(guild).catch((error) => logger.error('setup', 'Panneau de configuration impossible', error));
});

module.exports = { onGuildCreate, leaveIfBlacklisted };
