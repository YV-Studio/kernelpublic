'use strict';

const { EmbedBuilder } = require('discord.js');
const { getGuildConfig } = require('../storage/guildConfig');
const { COLORS } = require('../utils/embeds');

// Messages supprimés par le bot lui-même (modération) : déjà expliqués par un log de modération, pas de doublon dans le journal.
const ignored = new Map();
function ignoreDeletion(messageId) {
    ignored.set(messageId, Date.now() + 30_000);
    if (ignored.size > 500) for (const [id, until] of ignored) if (until < Date.now()) ignored.delete(id);
}
function wasIgnored(messageId) {
    const until = ignored.get(messageId);
    if (!until) return false;
    ignored.delete(messageId);
    return until > Date.now();
}

// Pas plus de 10 entrées toutes les 10 s par serveur : une suppression en masse ne doit pas remplir le salon.
const windows = new Map();
function allowed(guildId) {
    const now = Date.now();
    const state = windows.get(guildId) || { start: now, count: 0 };
    if (now - state.start > 10_000) { state.start = now; state.count = 0; }
    state.count += 1;
    windows.set(guildId, state);
    return state.count <= 10;
}

function target(guild, kind) {
    const config = getGuildConfig(guild.id);
    if (!config.isPro || !config.journal.channelId || !config.journal[kind]) return null;
    const channel = guild.channels.cache.get(config.journal.channelId);
    return channel?.isTextBased() ? channel : null;
}

async function write(guild, kind, embed) {
    const channel = target(guild, kind);
    if (!channel || !allowed(guild.id)) return;
    await channel.send({ embeds: [embed.setTimestamp()], allowedMentions: { parse: [] } }).catch(() => {});
}

const cut = (text, max) => (String(text || '').length > max ? String(text).slice(0, max - 1) + '…' : String(text || ''));

async function logDeleted(message) {
    if (!message.guild || message.partial || message.author?.bot || wasIgnored(message.id)) return;
    const files = message.attachments?.size ? `\n${message.attachments.size} fichier(s) joint(s)` : '';
    await write(message.guild, 'messages', new EmbedBuilder().setColor(COLORS.danger).setTitle('Message supprimé')
        .setDescription(`Auteur : ${message.author} dans ${message.channel}\n>>> ${cut(message.content, 900) || '(aucun texte)'}${files}`));
}

async function logEdited(before, after) {
    if (!after.guild || before.partial || after.partial || after.author?.bot) return;
    if (before.content === after.content) return;
    await write(after.guild, 'messages', new EmbedBuilder().setColor(COLORS.primary).setTitle('Message modifié')
        .setDescription(`Auteur : ${after.author} dans ${after.channel} ([voir](${after.url}))`)
        .addFields({ name: 'Avant', value: cut(before.content, 500) || '(vide)' }, { name: 'Après', value: cut(after.content, 500) || '(vide)' }));
}

async function logVoice(oldState, newState) {
    const guild = newState.guild;
    const member = newState.member || oldState.member;
    if (!member || member.user.bot || oldState.channelId === newState.channelId) return;
    const text = !oldState.channelId ? `${member} a rejoint ${newState.channel}`
        : !newState.channelId ? `${member} a quitté ${oldState.channel}`
            : `${member} est passé de ${oldState.channel} à ${newState.channel}`;
    await write(guild, 'voice', new EmbedBuilder().setColor(COLORS.primary).setTitle('Vocal').setDescription(text));
}

async function logRoles(oldMember, newMember) {
    if (oldMember.partial || oldMember.user?.bot) return;
    const before = oldMember.roles.cache;
    const after = newMember.roles.cache;
    const added = [...after.keys()].filter((id) => !before.has(id));
    const removed = [...before.keys()].filter((id) => !after.has(id));
    if (!added.length && !removed.length) return;
    const lines = [...added.map((id) => `+ <@&${id}>`), ...removed.map((id) => `- <@&${id}>`)];
    await write(newMember.guild, 'roles', new EmbedBuilder().setColor(COLORS.primary).setTitle('Rôles modifiés')
        .setDescription(`${newMember}\n${lines.join('\n')}`));
}

function peekIgnored(messageId) {
    return (ignored.get(messageId) || 0) > Date.now();
}

module.exports = { peekIgnored, ignoreDeletion, logDeleted, logEdited, logVoice, logRoles };
