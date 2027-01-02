'use strict';

const { Events } = require('discord.js');
const client = require('../client');
const { safeReply } = require('../utils/replies');
const logger = require('../utils/logger');
const { errorCode, describeError } = require('../utils/errorCodes');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const giveaways = require('../services/giveaways');
const polls = require('../services/polls');
const suggestions = require('../services/suggestions');
const { PREFIX } = require('../config');
const { isUserBlacklisted, refusalText } = require('../services/blacklist');
const confirm = require('../interactions/confirm');
const { getPrefix, localizeText, localizeInteraction } = require('../prefix/prefixes');

// Les commandes s'écrivent dans un message (voir src/prefix) : ce fichier ne traite plus que les
// composants (boutons, menus, fenêtres modales) des messages que le bot a envoyés.

// Gestionnaires de composants (boutons, menus, fenêtres modales). Chacun retourne true
// lorsqu'il a pris en charge l'interaction.
const componentHandlers = [
    require('../interactions/confirm').handle,
    require('../interactions/helpPager').handle,
    require('../interactions/reactionRoleDashboard').handle,
    require('../interactions/setupPanel').handle,
    require('../interactions/rules').handle,
    require('../interactions/roleButtons').handle,
    require('../interactions/twitchDashboard').handle,
    require('../interactions/youtubeDashboard').handle,
    require('../interactions/confessions').handle,
    require('../interactions/tickets').handle,
    require('../interactions/tempVoice').handle,
    require('../interactions/verification').handle,
    (interaction) => giveaways.handleJoin(interaction),
    (interaction) => polls.handleVote(interaction),
    (interaction) => suggestions.handleVote(interaction),
];

async function dispatch(interaction) {
    // Supprimer ses données reste possible en message privé, même pour une personne exclue du bot.
    if (confirm.isAlwaysAllowed(interaction)) return void await confirm.handle(interaction);

    // Membre blacklisté par le propriétaire du bot : plus aucun bouton, menu ni formulaire ne répond.
    if (isUserBlacklisted(interaction.user?.id)) {
        if (interaction.isRepliable()) await safeReply(interaction, refusalText(interaction.user.id));
        return;
    }

    if (!interaction.guild) {
        // En message privé, seuls les boutons et le menu du manuel (k!help) fonctionnent.
        if ((interaction.isButton() || interaction.isStringSelectMenu()) && await require('../interactions/helpPager').handle(interaction)) return;
        if (interaction.isRepliable()) await safeReply(interaction, 'Ce bouton ne fonctionne que sur un serveur.');
        return;
    }

    if (interaction.isChatInputCommand()) {
        // Anciennes commandes slash encore affichées par Discord : elles ne sont plus gérées.
        await safeReply(interaction, `Les commandes slash ne sont plus utilisées. Écris la commande dans le salon avec le préfixe \`${PREFIX}\` (exemple : \`${PREFIX}help\`).`);
        return;
    }

    localizeInteraction(interaction);
    const config = getGuildConfig(interaction.guild.id);
    const saveConfig = () => saveGuildConfig(interaction.guild.id);
    for (const handler of componentHandlers) {
        if (await handler(interaction, config, saveConfig)) return;
    }
}

client.on(Events.InteractionCreate, (interaction) => {
    dispatch(interaction).catch(async (error) => {
        logger.error('interaction', `Erreur ${errorCode(error)} sur ${interaction.customId || interaction.commandName}`, error);
        await safeReply(interaction, localizeText(`${describeError(error)} Réessaie dans un instant ou signale ce code avec \`${PREFIX}bugreport\`.`, getPrefix(interaction.guildId)));
    });
});

module.exports = { dispatch };
