'use strict';

const {
    EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder,
    TextInputStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
} = require('discord.js');
const client = require('../client');
const { BOT_NAME, BOT_VERSION } = require('../config');
const { COLORS } = require('../utils/embeds');
const { denyUnlessPermitted } = require('../utils/permissions');
const { truncate } = require('../utils/text');
const { EPHEMERAL } = require('../utils/replies');
const { emojiKeyFromString, findReaction } = require('../services/reactionRoles');

const PAGE_SIZE = 25;
const MAX_BINDINGS_PER_MESSAGE = 20;
const SESSION_TTL_MS = 5 * 60 * 1000;

const sessions = new Map(); // sessionId -> { msgId, channelId, roleId, page, totalPages, allRoles }

function buildRRDashboard(guild, config) {
    const entries = Object.entries(config.reactionRoles).filter(([, bindings]) => bindings && bindings.length > 0);
    const lines = entries.length === 0
        ? ['*Aucune liaison configurée.*']
        : entries.map(([messageId, bindings]) => {
            const text = bindings.map((binding) => {
                const role = guild.roles.cache.get(binding.roleId);
                return `${binding.emoji} -> ${role ? `**${role.name}**` : `~~${binding.roleId}~~`}`;
            }).join('  |  ');
            return `Message \`${messageId}\`\n${text}`;
        });

    const embed = new EmbedBuilder()
        .setTitle('Réaction-Rôle : tableau de bord')
        .setDescription(
            '> Associe un emoji à un rôle sur n\'importe quel message.\n' +
            '> Quand un membre réagit, le rôle est attribué automatiquement.\n\n' +
            `**Liaisons actives :**\n${lines.join('\n\n')}`
        )
        .setColor(COLORS.blurple)
        .setFooter({ text: `${entries.length} message(s) configuré(s) - ${BOT_NAME} v${BOT_VERSION}` })
        .setTimestamp();

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('rr_dash_add').setLabel('Ajouter').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('rr_dash_remove').setLabel('Supprimer').setStyle(ButtonStyle.Danger).setDisabled(entries.length === 0),
        new ButtonBuilder().setCustomId('rr_dash_refresh').setLabel('Actualiser').setStyle(ButtonStyle.Secondary)
    );
    return { embeds: [embed], components: [row] };
}

function buildRolePicker(session, sessionId, page) {
    const pageRoles = session.allRoles.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    const select = new StringSelectMenuBuilder()
        .setCustomId(`rr_rolesel_${sessionId}`)
        .setPlaceholder(`Choisis le rôle (page ${page + 1}/${session.totalPages})...`)
        .addOptions(pageRoles.map((role) =>
            new StringSelectMenuOptionBuilder().setLabel(truncate(role.name, 100)).setValue(role.id).setDescription(`ID : ${role.id}`)));

    const navigation = new ActionRowBuilder();
    if (session.totalPages > 1) {
        navigation.addComponents(
            new ButtonBuilder().setCustomId(`rr_page_${sessionId}_${page - 1}`).setLabel('Précédent').setStyle(ButtonStyle.Secondary).setDisabled(page === 0),
            new ButtonBuilder().setCustomId(`rr_page_${sessionId}_${page + 1}`).setLabel('Suivant').setStyle(ButtonStyle.Secondary).setDisabled(page >= session.totalPages - 1)
        );
    }
    navigation.addComponents(new ButtonBuilder().setCustomId('rr_dash_refresh').setLabel('Annuler').setStyle(ButtonStyle.Secondary));
    return [new ActionRowBuilder().addComponents(select), navigation];
}

function sessionExpired(interaction) {
    return interaction.update({ content: 'Session expirée. Relance `k!reactionrole`.', embeds: [], components: [] });
}

async function removeBotReaction(guild, config, messageId, binding) {
    const channelId = config.reactionRoleChannels[messageId];
    const channel = channelId && await guild.channels.fetch(channelId).catch(() => null);
    const message = channel && await channel.messages.fetch(messageId).catch(() => null);
    const reaction = message && findReaction(message, binding.emoji);
    // Seule la réaction du bot est retirée : celles des membres restent intactes.
    if (reaction) await reaction.users.remove(client.user.id).catch(() => {});
}

async function handle(interaction, config, saveConfig) {
    const id = interaction.customId || '';
    const isRR = id.startsWith('rr_');
    if (!isRR) return false;
    if (await denyUnlessPermitted(interaction, 'Administrator')) return true;
    const { guild } = interaction;

    if (interaction.isButton() && id === 'rr_dash_refresh') {
        await interaction.update(buildRRDashboard(guild, config));
        return true;
    }

    if (interaction.isButton() && id === 'rr_dash_add') {
        const modal = new ModalBuilder().setCustomId('rr_modal_add').setTitle('Ajouter une liaison');
        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('rr_msg_id').setLabel('ID du message cible').setStyle(TextInputStyle.Short).setRequired(true).setPlaceholder('Ex : 1234567890123456789')
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('rr_chan_id').setLabel('ID du salon (vide = salon actuel)').setStyle(TextInputStyle.Short).setRequired(false).setPlaceholder('Ex : 1234567890123456789')
            )
        );
        await interaction.showModal(modal);
        return true;
    }

    if (interaction.isButton() && id === 'rr_dash_remove') {
        const entries = Object.entries(config.reactionRoles).filter(([, bindings]) => bindings && bindings.length > 0);
        if (entries.length === 0) {
            await interaction.update(buildRRDashboard(guild, config));
            return true;
        }

        const buttons = [];
        for (const [messageId, bindings] of entries) {
            for (const binding of bindings) {
                const role = guild.roles.cache.get(binding.roleId);
                buttons.push(new ButtonBuilder()
                    .setCustomId(`rr_del_${messageId}_${binding.roleId}`)
                    .setLabel(truncate(`${binding.emoji} ${role ? role.name : binding.roleId} (msg ${messageId.slice(-6)})`, 80))
                    .setStyle(ButtonStyle.Danger));
            }
        }
        const rows = [];
        for (let i = 0; i < Math.min(buttons.length, 20); i += 5) rows.push(new ActionRowBuilder().addComponents(buttons.slice(i, i + 5)));
        rows.push(new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('rr_dash_refresh').setLabel('Retour').setStyle(ButtonStyle.Secondary)
        ));

        await interaction.update({
            embeds: [new EmbedBuilder().setTitle('Supprimer une liaison').setDescription('Clique sur la liaison à supprimer :').setColor(COLORS.danger).setTimestamp()],
            components: rows,
        });
        return true;
    }

    if (interaction.isButton() && id.startsWith('rr_del_')) {
        const match = /^rr_del_(\d+)_(\d+)$/.exec(id);
        if (!match) {
            await interaction.reply({ content: 'Identifiant invalide.', flags: EPHEMERAL });
            return true;
        }
        const [, messageId, roleId] = match;
        const bindings = config.reactionRoles[messageId];
        if (bindings) {
            const removed = bindings.find((binding) => binding.roleId === roleId);
            config.reactionRoles[messageId] = bindings.filter((binding) => binding.roleId !== roleId);
            if (config.reactionRoles[messageId].length === 0) {
                delete config.reactionRoles[messageId];
            }
            saveConfig();
            if (removed) await removeBotReaction(guild, config, messageId, removed);
            if (!config.reactionRoles[messageId]) delete config.reactionRoleChannels[messageId];
            saveConfig();
        }
        await interaction.update(buildRRDashboard(guild, config));
        return true;
    }

    if (interaction.isModalSubmit() && id === 'rr_modal_add') {
        const messageId = interaction.fields.getTextInputValue('rr_msg_id').trim();
        const channelIdRaw = interaction.fields.getTextInputValue('rr_chan_id').trim();
        const channel = channelIdRaw
            ? guild.channels.cache.get(channelIdRaw) || await guild.channels.fetch(channelIdRaw).catch(() => null)
            : interaction.channel;

        if (!channel?.isTextBased()) {
            await interaction.reply({ content: `Salon \`${channelIdRaw}\` introuvable.`, flags: EPHEMERAL });
            return true;
        }
        const targetMessage = await channel.messages.fetch(messageId).catch(() => null);
        if (!targetMessage) {
            await interaction.reply({ content: `Message \`${messageId}\` introuvable dans ${channel}. Vérifie l'ID et le salon.`, flags: EPHEMERAL });
            return true;
        }
        if ((config.reactionRoles[messageId] || []).length >= MAX_BINDINGS_PER_MESSAGE) {
            await interaction.reply({ content: `Maximum ${MAX_BINDINGS_PER_MESSAGE} liaisons par message.`, flags: EPHEMERAL });
            return true;
        }

        const allRoles = guild.roles.cache
            .filter((role) => !role.managed && role.id !== guild.id)
            .sort((a, b) => b.position - a.position)
            .map((role) => ({ id: role.id, name: role.name }));
        if (allRoles.length === 0) {
            await interaction.reply({ content: 'Aucun rôle disponible.', flags: EPHEMERAL });
            return true;
        }

        const sessionId = `${interaction.user.id}_${Date.now()}`;
        const session = { msgId: messageId, channelId: channel.id, roleId: null, totalPages: Math.ceil(allRoles.length / PAGE_SIZE), allRoles };
        sessions.set(sessionId, session);
        setTimeout(() => sessions.delete(sessionId), SESSION_TTL_MS).unref();

        await interaction.reply({
            embeds: [new EmbedBuilder()
                .setTitle('Étape 1 : choisis le rôle')
                .setDescription(`Message cible : \`${messageId}\` dans ${channel}\n\nSélectionne le rôle (${allRoles.length} rôles, ${session.totalPages} page(s)) :`)
                .setColor(COLORS.blurple)],
            components: buildRolePicker(session, sessionId, 0),
            flags: EPHEMERAL,
        });
        return true;
    }

    if (interaction.isButton() && id.startsWith('rr_page_')) {
        const parts = id.split('_');
        const page = Number.parseInt(parts[parts.length - 1], 10);
        const sessionId = parts.slice(2, -1).join('_');
        const session = sessions.get(sessionId);
        if (!session) {
            await sessionExpired(interaction);
            return true;
        }
        await interaction.update({ components: buildRolePicker(session, sessionId, page) });
        return true;
    }

    if (interaction.isStringSelectMenu() && id.startsWith('rr_rolesel_')) {
        const sessionId = id.slice('rr_rolesel_'.length);
        const session = sessions.get(sessionId);
        if (!session) {
            await sessionExpired(interaction);
            return true;
        }

        const roleId = interaction.values[0];
        if ((config.reactionRoles[session.msgId] || []).some((binding) => binding.roleId === roleId)) {
            const role = guild.roles.cache.get(roleId);
            await interaction.update({ content: `Le rôle **${role?.name || roleId}** est déjà lié à ce message. Choisis-en un autre.`, embeds: [], components: [] });
            return true;
        }
        session.roleId = roleId;

        const modal = new ModalBuilder().setCustomId(`rr_modal_emoji_${sessionId}`).setTitle('Étape 2 : choisis un emoji');
        modal.addComponents(new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId('rr_emoji_input')
                .setLabel('Emoji à utiliser')
                .setStyle(TextInputStyle.Short)
                .setRequired(true)
                .setMaxLength(60)
                .setPlaceholder('Colle un emoji, ou un emoji personnalisé : <:nom:id>')
        ));
        await interaction.showModal(modal);
        return true;
    }

    if (interaction.isModalSubmit() && id.startsWith('rr_modal_emoji_')) {
        const sessionId = id.slice('rr_modal_emoji_'.length);
        const session = sessions.get(sessionId);
        if (!session) {
            await interaction.reply({ content: 'Session expirée. Relance `k!reactionrole`.', flags: EPHEMERAL });
            return true;
        }

        const emoji = interaction.fields.getTextInputValue('rr_emoji_input').trim();
        const bindings = config.reactionRoles[session.msgId] || (config.reactionRoles[session.msgId] = []);
        if (bindings.some((binding) => emojiKeyFromString(binding.emoji) === emojiKeyFromString(emoji))) {
            await interaction.reply({ content: `L'emoji ${emoji} est déjà utilisé sur ce message. Relance \`k!reactionrole\` et choisis-en un autre.`, flags: EPHEMERAL });
            return true;
        }

        await interaction.deferUpdate();

        const channel = guild.channels.cache.get(session.channelId);
        const message = channel && await channel.messages.fetch(session.msgId).catch(() => null);
        if (message) {
            // Le bot réagit lui-même : c'est la vérification que l'emoji est valide et accessible.
            const reacted = await message.react(emoji).then(() => true, () => false);
            if (!reacted) {
                if (bindings.length === 0) delete config.reactionRoles[session.msgId];
                await interaction.followUp({ content: `\`${emoji}\` n'est pas un emoji valide (ou le bot n'y a pas accès). Relance \`k!reactionrole\` et réessaie.`, flags: EPHEMERAL });
                return true;
            }
        }

        bindings.push({ emoji, roleId: session.roleId });
        config.reactionRoleChannels[session.msgId] = session.channelId;
        saveConfig();
        sessions.delete(sessionId);

        const role = guild.roles.cache.get(session.roleId);
        const dashboard = buildRRDashboard(guild, config);
        dashboard.content = `Liaison créée : ${emoji} -> **${role?.name || session.roleId}** sur le message \`${session.msgId}\`.`;
        await interaction.editReply(dashboard);
        return true;
    }

    return false;
}

module.exports = { handle, buildRRDashboard };
