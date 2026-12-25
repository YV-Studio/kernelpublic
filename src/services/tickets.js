'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, AttachmentBuilder, ChannelType, PermissionFlagsBits } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { memberHas } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

const OPEN_ID = 'ticket_open';
const CLOSE_ID = 'ticket_close';
const CONFIRM_ID = 'ticket_close_ok';
const MAX_TRANSCRIPT_MESSAGES = 1000;
const DELETE_DELAY_MS = 5000;

const TICKET_ALLOW = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks];

function buildPanel() {
    return {
        embeds: [new EmbedBuilder()
            .setTitle('Besoin d\'aide ?')
            .setDescription('Appuie sur le bouton pour ouvrir un ticket. Un salon privé est créé : seuls toi et le staff peuvent le voir.')
            .setColor(COLORS.primary)],
        components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(OPEN_ID).setLabel('Ouvrir un ticket').setStyle(ButtonStyle.Primary)
        )],
    };
}

// Oublie les tickets dont le salon a été supprimé à la main.
function pruneOpen(guild, config) {
    let changed = false;
    for (const channelId of Object.keys(config.tickets.open)) {
        if (!guild.channels.cache.has(channelId)) {
            delete config.tickets.open[channelId];
            changed = true;
        }
    }
    if (changed) saveGuildConfig(guild.id);
}

// Le staff du ticket : rôle staff, « Gérer les salons » ou administrateur.
function isTicketStaff(member, config) {
    if (!member) return false;
    if (config.tickets.staffRoleId && member.roles?.cache?.has(config.tickets.staffRoleId)) return true;
    return memberHas(member, 'ManageChannels') || memberHas(member, 'Administrator');
}

// Peut fermer : le créateur du ticket ou le staff.
function canClose(member, config, ticket) {
    return member?.id === ticket.userId || isTicketStaff(member, config);
}

function staffRoleOf(guild, config) {
    const roleId = config.tickets.staffRoleId;
    const role = roleId ? guild.roles.cache.get(roleId) : null;
    return role && role.id !== guild.id ? role : null;
}

// Ouvre un ticket pour le membre. Retourne { channel } ou { error: 'texte pour le membre' }.
async function openTicket(guild, member, config) {
    const tickets = config.tickets;
    const staffRole = staffRoleOf(guild, config);
    if (!staffRole) return { error: 'Les tickets ne sont pas encore configurés : demande à un administrateur de faire `k!ticket config`.' };

    pruneOpen(guild, config);
    const mine = Object.entries(tickets.open).filter(([, ticket]) => ticket.userId === member.id);
    if (mine.length >= tickets.maxPerUser) {
        return { error: `Tu as déjà un ticket ouvert : <#${mine[0][0]}>.` };
    }

    tickets.counter += 1;
    const number = tickets.counter;
    const category = tickets.categoryId ? guild.channels.cache.get(tickets.categoryId) : null;
    let channel;
    try {
        channel = await guild.channels.create({
            name: `ticket-${String(number).padStart(4, '0')}`,
            type: ChannelType.GuildText,
            parent: category?.type === ChannelType.GuildCategory ? category.id : undefined,
            topic: `Ticket n°${number} de ${member.user?.username || member.id}`,
            permissionOverwrites: [
                { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
                { id: member.id, allow: TICKET_ALLOW },
                { id: staffRole.id, allow: [...TICKET_ALLOW, PermissionFlagsBits.ManageMessages] },
                { id: guild.client.user.id, allow: [...TICKET_ALLOW, PermissionFlagsBits.ManageChannels] },
            ],
            reason: `Ticket ${number}`,
        });
    } catch {
        saveGuildConfig(guild.id);
        return { error: 'Je n\'ai pas pu créer le salon : il me faut la permission « Gérer les salons » (et la catégorie choisie doit m\'être accessible).' };
    }

    tickets.open[channel.id] = { userId: member.id, number, openedAt: Date.now() };
    saveGuildConfig(guild.id);

    const saved = tickets.logChannelId && guild.channels.cache.has(tickets.logChannelId);
    await channel.send({
        content: `${member} ${staffRole}`,
        embeds: [new EmbedBuilder()
            .setTitle(`Ticket n°${number}`)
            .setDescription(`Explique ton problème, le staff te répond ici.${saved ? '\n\n-# La conversation est enregistrée dans le journal du staff quand le ticket est fermé.' : ''}`)
            .setColor(COLORS.primary)],
        components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(CLOSE_ID).setLabel('Fermer le ticket').setStyle(ButtonStyle.Danger)
        )],
        allowedMentions: { users: [member.id], roles: [staffRole.id] },
    }).catch(() => {});
    return { channel };
}

// Texte de la transcription : une ligne par message, du plus ancien au plus récent.
async function collectMessages(channel, max = MAX_TRANSCRIPT_MESSAGES) {
    const all = [];
    let before;
    while (all.length < max) {
        const page = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
        if (!page || page.size === 0) break;
        const batch = [...page.values()];
        all.push(...batch);
        before = batch[batch.length - 1].id;
        if (page.size < 100) break;
    }
    return all.slice(0, max).reverse();
}

function formatTranscript(ticket, messages) {
    const lines = [`Ticket n°${ticket.number} - ouvert par ${ticket.userId} le ${new Date(ticket.openedAt).toISOString()}`, ''];
    for (const message of messages) {
        const when = new Date(message.createdTimestamp).toISOString().replace('T', ' ').slice(0, 19);
        const body = message.content || (message.embeds?.length ? '[embed]' : '');
        lines.push(`[${when}] ${message.author?.username || '?'} (${message.author?.id || '?'}) : ${body}`);
        for (const attachment of message.attachments?.values?.() || []) lines.push(`    [fichier] ${attachment.url}`);
    }
    return lines.join('\n');
}

// Ferme le ticket : transcription dans le journal (si configuré), puis suppression du salon.
// Retourne { logged: boolean, messages: n }.
async function closeTicket(channel, closer, config) {
    const guild = channel.guild;
    const ticket = config.tickets.open[channel.id];
    if (!ticket || ticket.closing) return null; // déjà en cours de fermeture : pas de double transcription
    ticket.closing = true;

    let logged = false;
    let count = 0;
    const logChannel = config.tickets.logChannelId && guild.channels.cache.get(config.tickets.logChannelId);
    if (logChannel?.isTextBased()) {
        const messages = await collectMessages(channel);
        count = messages.length;
        const file = new AttachmentBuilder(Buffer.from(formatTranscript(ticket, messages), 'utf8'), { name: `ticket-${String(ticket.number).padStart(4, '0')}.txt` });
        logged = await logChannel.send({
            embeds: [new EmbedBuilder()
                .setTitle(`Ticket n°${ticket.number} fermé`)
                .setColor(COLORS.warning)
                .setDescription(`Ouvert par <@${ticket.userId}>\nFermé par <@${closer.id}>\n${count} message(s) dans la transcription.`)
                .setTimestamp()],
            files: [file],
            allowedMentions: { parse: [] },
        }).then(() => true, () => false);
    }

    await channel.send(`Ticket fermé par ${closer}. Ce salon sera supprimé dans ${DELETE_DELAY_MS / 1000} secondes.`).catch(() => {});
    const timer = setTimeout(async () => {
        await channel.delete(`Ticket ${ticket.number} fermé`).catch(() => {});
        delete getGuildConfig(guild.id).tickets.open[channel.id];
        saveGuildConfig(guild.id);
    }, DELETE_DELAY_MS);
    timer.unref?.();
    return { logged, messages: count };
}

module.exports = { OPEN_ID, CLOSE_ID, CONFIRM_ID, buildPanel, pruneOpen, isTicketStaff, canClose, staffRoleOf, openTicket, closeTicket, collectMessages, formatTranscript, TICKET_ALLOW };
