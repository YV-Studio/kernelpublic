'use strict';

const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder,
    RESTJSONErrorCodes, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, UserSelectMenuBuilder, escapeMarkdown,
} = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { saveGuildConfig } = require('../storage/guildConfig');
const { applyVoiceControl, describeSaves, canDisconnect, lists } = require('../services/tempVoiceControls');
const { emojiOption, ensureEmojis } = require('../services/emojis');
const voice = require('../services/tempVoice');
const logger = require('../utils/logger');

const prefix = 'tempvoice:';
const PANEL_VERSION = 5;
const id = (channelId, action) => prefix + channelId + ':' + action;
const row = (...components) => new ActionRowBuilder().addComponents(components);
const noMentions = { parse: [] };
const ownerOnly = 'Connecte-toi à ce vocal. Seul son propriétaire peut utiliser le panneau.';
const modeDetails = {
    ouvert: { color: COLORS.success, help: 'Les membres autorisés par la catégorie peuvent rejoindre.' },
    ferme: { color: COLORS.warning, help: 'Visible. Seules les personnes autorisées peuvent rejoindre.' },
    prive: { color: COLORS.blurple, help: 'Masqué pour les membres sans accès.' },
};
const buttonIcons = {
    ouvert: 'voice_open',
    ferme: 'voice_closed',
    prive: 'voice_private',
    reglages: 'help_setup',
    statut: 'help_info',
    media: 'help_advanced',
    allowed: 'help_roles',
    blocked: 'help_moderation',
    transferer: 'help_community',
    deconnecter: 'voice_disconnect',
    purge: 'help_alerts',
    sauver: 'voice_save',
    charger: 'voice_load',
    'effacer-saves': 'voice_delete',
    reinitialiser: 'voice_reset',
};
const permissionIcons = {
    micro: 'voice_mic',
    pushToTalk: 'voice_mic',
    video: 'voice_video',
    sons: 'voice_soundboard',
    chat: 'help_community',
    invitations: 'help_roles',
};

function button(channelId, action, label, style = ButtonStyle.Secondary) {
    const control = new ButtonBuilder().setCustomId(id(channelId, action)).setLabel(label).setStyle(style);
    const emoji = emojiOption(buttonIcons[action]);
    if (emoji) control.setEmoji(emoji);
    return control;
}

function panel(channel, room) {
    const { color, help } = modeDetails[room.mode];
    const modeButtons = Object.entries(voice.modes).map(([key, label]) =>
        button(channel.id, key, label, room.mode === key ? ButtonStyle.Primary : ButtonStyle.Secondary));
    const restrictions = room.disabled.map(key => voice.media[key]?.label).filter(Boolean);
    const savedStatus = (room.status || '').replace(/\s+/g, ' ');
    const status = savedStatus.length > 140 ? savedStatus.slice(0, 139) + '…' : savedStatus;
    const owner = channel.guild.members.cache.get(room.ownerId);
    const avatar = owner?.displayAvatarURL?.();
    const ownerLabel = { name: 'Kernel · Contrôleur vocal', ...(avatar ? { iconURL: avatar } : {}) };
    return {
        embeds: [new EmbedBuilder().setColor(color).setAuthor(ownerLabel).setTitle(channel.name)
            .setDescription('Salon de <@' + room.ownerId + '>')
            .addFields(
                { name: 'Accès · ' + voice.modes[room.mode], value: help },
                { name: 'Places', value: channel.userLimit ? String(channel.userLimit) : 'Illimitées', inline: true },
                { name: 'Liste blanche', value: String(room.allowed.length), inline: true },
                { name: 'Liste noire', value: String(room.blocked.length), inline: true },
                { name: 'Statut vocal', value: status ? escapeMarkdown(status) : 'Aucun statut' },
                { name: 'Restrictions actives', value: restrictions.length ? restrictions.join(' · ') : 'Autorisations de la catégorie' },
            )
            .setFooter({ text: 'Contrôles réservés au propriétaire présent dans le vocal' })],
        components: [
            row(...modeButtons),
            row(button(channel.id, 'reglages', 'Nom et places'), button(channel.id, 'statut', 'Statut'),
                button(channel.id, 'media', 'Permissions')),
            row(button(channel.id, 'allowed', 'Liste blanche'), button(channel.id, 'blocked', 'Liste noire'),
                button(channel.id, 'transferer', 'Transférer')),
            row(button(channel.id, 'deconnecter', 'Déconnecter'), button(channel.id, 'purge', 'Purger', ButtonStyle.Danger),
                button(channel.id, 'reinitialiser', 'Réinitialiser', ButtonStyle.Danger)),
            row(button(channel.id, 'sauver', 'Sauvegarder', ButtonStyle.Success), button(channel.id, 'charger', 'Charger'),
                button(channel.id, 'effacer-saves', 'Supprimer les saves', ButtonStyle.Danger)),
        ],
        allowedMentions: noMentions,
    };
}

async function refreshPanel(channel, room, { create = false, upgradeOnly = false } = {}) {
    if (channel.client?.application?.emojis) await ensureEmojis(channel.client);
    const revision = [PANEL_VERSION, ...Object.values(buttonIcons).map(name => emojiOption(name)?.id || '')].join(':');
    if (upgradeOnly && (!room.panelId || room.panelVersion === revision)) return false;
    try {
        if (room.panelId) {
            try {
                await channel.messages.edit(room.panelId, panel(channel, room));
                if (room.panelVersion !== revision) {
                    room.panelVersion = revision;
                    saveGuildConfig(channel.guild.id);
                }
                return true;
            } catch (error) {
                if (error.code !== RESTJSONErrorCodes.UnknownMessage) throw error;
                room.panelId = null;
                saveGuildConfig(channel.guild.id);
            }
        }
        if (!create) return false;
        const message = await channel.send(panel(channel, room));
        room.panelId = message.id;
        room.panelVersion = revision;
        saveGuildConfig(channel.guild.id);
        return true;
    } catch (error) {
        logger.warn('vocal', 'Panneau inaccessible dans le salon ' + channel.id, error);
        return false;
    }
}

function input(field, label, value, max, required) {
    const builder = new TextInputBuilder().setCustomId(field).setLabel(label)
        .setStyle(TextInputStyle.Short).setMaxLength(max).setRequired(required);
    if (value) builder.setValue(value);
    return row(builder);
}

function settingsModal(channel) {
    return new ModalBuilder().setCustomId(id(channel.id, 'modifier')).setTitle('Réglages du vocal')
        .addComponents(
            input('nom', 'Nom du vocal', channel.name, 100, true),
            input('limite', 'Nombre de places (0 = illimité)', String(channel.userLimit), 2, true),
        );
}

function statusModal(channel, room) {
    return new ModalBuilder().setCustomId(id(channel.id, 'ecrire-statut')).setTitle('Statut du vocal')
        .addComponents(input('statut', 'Statut (vide = effacer)', room.status, 500, false));
}

function userMenu(channel, action, placeholder) {
    return row(new UserSelectMenuBuilder().setCustomId(id(channel.id, action)).setPlaceholder(placeholder));
}

function showList(interaction, channel, room, action) {
    const members = room[action].map(memberId => '<@' + memberId + '>').join(', ');
    const help = action === 'allowed'
        ? 'Les membres choisis gardent accès, même en mode privé.'
        : 'Les membres choisis ne peuvent plus rejoindre ce vocal.';
    return interaction.reply({
        content: '**' + lists[action] + '** · ' + (members || 'Vide') + '\n' + help
            + ' Choisis un membre pour l’ajouter ou le retirer.',
        components: [userMenu(channel, 'liste-' + action, 'Choisir un membre')],
        flags: EPHEMERAL, allowedMentions: noMentions,
    });
}

// Menu des 3 emplacements de sauvegarde. onlyFilled : pour charger, seuls les emplacements remplis sont proposés.
function slotMenu(channel, userId, action, placeholder, { onlyFilled = false } = {}) {
    const options = describeSaves(channel.guild, userId)
        .filter(entry => !onlyFilled || !entry.empty)
        .map(entry => ({
            value: String(entry.slot), label: 'Emplacement ' + entry.slot + (entry.active ? ' (utilisé pour tes prochains vocaux)' : ''),
            description: entry.summary.slice(0, 100),
        }));
    return row(new StringSelectMenuBuilder().setCustomId(id(channel.id, action)).setPlaceholder(placeholder).addOptions(options));
}

function mediaMenu(channel, room, result) {
    return {
        content: '**Permissions du vocal**\n' + (result ? result + '\n' : '')
            + 'Le propriétaire et la liste blanche conservent les permissions autorisées par la catégorie.',
        components: [row(new StringSelectMenuBuilder().setCustomId(id(channel.id, 'audio-video'))
            .setPlaceholder('Choisir une restriction')
            .addOptions(Object.entries(voice.media).map(([value, item]) => ({
                value, label: item.label, emoji: emojiOption(permissionIcons[value]), description: room.disabled.includes(value)
                    ? item.active || 'Restriction active'
                    : 'Droits habituels de la catégorie',
            }))))],
    };
}

function controlFrom(interaction, action, targetId) {
    if (Object.hasOwn(voice.modes, action)) return ['mode', { mode: action }];
    switch (action) {
        case 'modifier': {
            const limit = interaction.fields.getTextInputValue('limite').trim();
            return ['settings', { name: interaction.fields.getTextInputValue('nom'), limit: /^\d{1,2}$/.test(limit) ? Number(limit) : NaN }];
        }
        case 'ecrire-statut': return ['status', { status: interaction.fields.getTextInputValue('statut') }];
        case 'liste-allowed': return ['list', { list: 'allowed', memberId: interaction.values[0] }];
        case 'liste-blocked': return ['list', { list: 'blocked', memberId: interaction.values[0] }];
        case 'audio-video': return ['media', { key: interaction.values[0] }];
        case 'confirmer-transfert': return ['transfer', { memberId: interaction.values[0] }];
        case 'confirmer-purge': return ['purge', { confirmed: true }];
        case 'confirmer-deconnexion': return ['disconnect', { memberId: targetId, confirmed: true }];
        case 'confirmer-sauver': return ['save', { slot: Number(interaction.values[0]) }];
        case 'confirmer-charger': return ['load', { slot: Number(interaction.values[0]) }];
        case 'confirmer-reinit': return ['reset', { confirmed: true }];
        case 'confirmer-effacer': return ['clearSaves', { confirmed: true }];
        default: return [];
    }
}

async function handle(interaction) {
    if (!interaction.customId?.startsWith(prefix)) return false;
    const [channelId, action, targetId] = interaction.customId.slice(prefix.length).split(':');
    const current = voice.controlledRoom(interaction.guild, interaction.user.id, channelId);
    if (!current || interaction.channelId !== channelId) {
        await replyEphemeral(interaction, ownerOnly);
        return true;
    }
    const { channel, room } = current;
    switch (action) {
        case 'reglages':
            await interaction.showModal(settingsModal(channel));
            return true;
        case 'statut':
            await interaction.showModal(statusModal(channel, room));
            return true;
        case 'allowed':
        case 'blocked':
            await showList(interaction, channel, room, action);
            return true;
        case 'media':
            await interaction.reply({ ...mediaMenu(channel, room), flags: EPHEMERAL });
            return true;
        case 'deconnecter':
            if (!channel.members.some(member => canDisconnect(channel, room, member))) {
                await replyEphemeral(interaction, 'Aucun membre à déconnecter dans ce vocal.');
                return true;
            }
            await interaction.reply({
                content: 'Choisis un membre actuellement dans le vocal.',
                components: [userMenu(channel, 'choisir-deconnexion', 'Qui déconnecter ?')],
                flags: EPHEMERAL,
            });
            return true;
        case 'choisir-deconnexion': {
            const member = channel.members.get(interaction.values[0]);
            if (!canDisconnect(channel, room, member)) {
                await interaction.update({ content: 'Ce membre a quitté le vocal ou fait partie des membres protégés.', components: [] });
                return true;
            }
            await interaction.update({
                content: 'Déconnecter <@' + member.id + '> du vocal ?',
                components: [row(button(channelId, 'confirmer-deconnexion:' + member.id, 'Déconnecter', ButtonStyle.Danger))],
                allowedMentions: noMentions,
            });
            return true;
        }
        case 'transferer':
            await interaction.reply({
                content: 'Choisis un membre présent dans le vocal. Il en deviendra propriétaire.',
                components: [userMenu(channel, 'confirmer-transfert', 'Choisir le nouveau propriétaire')],
                flags: EPHEMERAL,
            });
            return true;
        case 'sauver':
            await interaction.reply({
                content: 'Choisis l’emplacement de sauvegarde (' + voice.SLOTS + ' au total). Nom, places, accès et permissions y sont enregistrés ; un emplacement déjà rempli est remplacé. '
                    + 'La sauvegarde choisie sert pour tes prochains vocaux.',
                components: [slotMenu(channel, interaction.user.id, 'confirmer-sauver', 'Choisir un emplacement')],
                flags: EPHEMERAL,
            });
            return true;
        case 'charger': {
            const filled = describeSaves(interaction.guild, interaction.user.id).some(entry => !entry.empty);
            if (!filled) {
                await replyEphemeral(interaction, 'Tu n’as aucune sauvegarde. Utilise d’abord « Sauvegarder ».');
                return true;
            }
            await interaction.reply({
                content: 'Choisis la sauvegarde à appliquer à ce vocal (nom, places, accès, permissions). Les listes blanche et noire ne changent pas.',
                components: [slotMenu(channel, interaction.user.id, 'confirmer-charger', 'Choisir une sauvegarde', { onlyFilled: true })],
                flags: EPHEMERAL,
            });
            return true;
        }
        case 'reinitialiser':
            await interaction.reply({
                content: 'Réinitialiser ce vocal ? Nom et places par défaut, accès ouvert, listes blanche et noire vidées, restrictions et statut retirés. Les membres présents restent. Tes sauvegardes ne changent pas.',
                components: [row(button(channelId, 'confirmer-reinit', 'Oui, réinitialiser', ButtonStyle.Danger))],
                flags: EPHEMERAL,
            });
            return true;
        case 'effacer-saves': {
            const count = describeSaves(interaction.guild, interaction.user.id).filter(entry => !entry.empty).length;
            if (!count) {
                await replyEphemeral(interaction, 'Tu n’as aucune sauvegarde.');
                return true;
            }
            await interaction.reply({
                content: 'Supprimer tes ' + count + ' sauvegarde(s) ? Tes prochains vocaux auront les réglages par défaut. Ce vocal ne change pas.',
                components: [row(button(channelId, 'confirmer-effacer', 'Oui, tout supprimer', ButtonStyle.Danger))],
                flags: EPHEMERAL,
            });
            return true;
        }
        case 'purge':
            await interaction.reply({
                content: 'Déconnecter les membres du vocal ? Le propriétaire, les administrateurs et la liste blanche restent.',
                components: [row(button(channelId, 'confirmer-purge', 'Oui, déconnecter', ButtonStyle.Danger))],
                flags: EPHEMERAL,
            });
            return true;
        default:
            if (action.startsWith('confirmer-') || action.startsWith('liste-') || action === 'audio-video') {
                await interaction.deferUpdate();
            } else {
                await interaction.deferReply({ flags: EPHEMERAL });
            }
    }

    await voice.serialize(interaction.guild.id, async () => {
        const latest = voice.controlledRoom(interaction.guild, interaction.user.id, channelId);
        if (!latest) return interaction.editReply({ content: ownerOnly, components: [] });
        try {
            const result = await applyVoiceControl(latest.channel, latest.room, ...controlFrom(interaction, action, targetId));
            const reply = action === 'audio-video'
                ? mediaMenu(latest.channel, latest.room, result.message)
                : { content: result.message, components: [] };
            await interaction.editReply({ ...reply, allowedMentions: noMentions });
            if (result.ok) await refreshPanel(latest.channel, latest.room);
        } catch (error) {
            logger.warn('vocal', 'Action ' + action + ' impossible dans ' + channelId, error);
            await interaction.editReply({ content: 'Action impossible. Vérifie les permissions de Kernel et réessaie.', components: [] });
        }
    });
    return true;
}

module.exports = { handle, refreshPanel };
