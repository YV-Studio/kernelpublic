'use strict';

// Menus et boutons du panneau de configuration (src/services/setupPanel.js).

const { limits } = require('../config');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPermitted } = require('../utils/permissions');
const { replyEphemeral, EPHEMERAL } = require('../utils/replies');
const { getPrefix } = require('../prefix/prefixes');
const { buildHelpMessage, firstPageOf } = require('../services/help');
const {
    PAGE_ID, ROLES_ID, LOG_ID, REFRESH_ID, buildPanelMessage, quickStartEmbeds, accessEmbed,
} = require('../services/setupPanel');

// Guide : ouvert pour tout le monde, en réponse visible par lui seul.
async function openPage(interaction) {
    const [value] = interaction.values;
    if (value === 'start') return interaction.reply({ embeds: quickStartEmbeds(), flags: EPHEMERAL });
    if (value === 'access') return interaction.reply({ embeds: [accessEmbed(interaction.guild)], flags: EPHEMERAL });
    if (value.startsWith('help:')) {
        const message = buildHelpMessage(firstPageOf(value.slice('help:'.length)), interaction.user.id, interaction.client, getPrefix(interaction.guildId));
        return interaction.reply({ ...message, flags: EPHEMERAL });
    }
}

// Rôles qui ont accès à toutes les commandes : réservé au propriétaire du serveur, comme k!permall.
async function chooseAccessRoles(interaction) {
    const { guild } = interaction;
    if (interaction.user.id !== guild.ownerId) {
        return replyEphemeral(interaction, 'Seul le propriétaire du serveur peut choisir les rôles qui ont accès à toutes les commandes. Demande-lui de le faire ici, ou avec `k!permall @rôle`.');
    }

    const valid = [];
    const rejected = [];
    for (const id of interaction.values) {
        const role = guild.roles.cache.get(id);
        if (!role || role.id === guild.id || role.managed) rejected.push(role?.name ?? id);
        else valid.push(role);
    }
    const kept = valid.slice(0, limits.commandRoles);

    const config = getGuildConfig(guild.id);
    config.commandRoleIds = kept.map((role) => role.id);
    saveGuildConfig(guild.id);

    await interaction.update(buildPanelMessage(guild));
    const summary = kept.length > 0
        ? `Ces rôles ont maintenant accès à toutes les commandes du bot : ${kept.map((role) => `**${role.name}**`).join(', ')}. La hiérarchie des rôles reste appliquée.`
        : 'Plus aucun rôle n\'a accès à toutes les commandes : seuls les membres « Administrateur » configurent le bot.';
    const ignored = rejected.length > 0 ? ` Ignorés (@everyone ou rôle d'intégration) : ${rejected.join(', ')}.` : '';
    return interaction.followUp({ content: summary + ignored, flags: EPHEMERAL });
}

async function chooseLogChannel(interaction) {
    if (await denyUnlessPermitted(interaction, 'Administrator')) return;
    const { guild } = interaction;
    const channel = guild.channels.cache.get(interaction.values[0]);
    if (!channel?.isTextBased() || !channel.permissionsFor(guild.members.me)?.has(['ViewChannel', 'SendMessages', 'EmbedLinks'])) {
        return replyEphemeral(interaction, 'Je ne peux pas écrire dans ce salon : donne-moi « Voir le salon », « Envoyer des messages » et « Intégrer des liens » dedans, ou choisis-en un autre.');
    }

    getGuildConfig(guild.id).logChannelId = channel.id;
    saveGuildConfig(guild.id);
    await interaction.update(buildPanelMessage(guild));
    return interaction.followUp({ content: `Salon de logs de modération défini : ${channel}.`, flags: EPHEMERAL });
}

async function refresh(interaction) {
    if (await denyUnlessPermitted(interaction, 'Administrator')) return;
    return interaction.update(buildPanelMessage(interaction.guild));
}

async function handle(interaction) {
    const run = (task) => task(interaction).then(() => true);
    if (interaction.isStringSelectMenu() && interaction.customId === PAGE_ID) return run(openPage);
    if (interaction.isRoleSelectMenu() && interaction.customId === ROLES_ID) return run(chooseAccessRoles);
    if (interaction.isChannelSelectMenu() && interaction.customId === LOG_ID) return run(chooseLogChannel);
    if (interaction.isButton() && interaction.customId === REFRESH_ID) return run(refresh);
    return false;
}

module.exports = { handle };
