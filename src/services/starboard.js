'use strict';

const { EmbedBuilder } = require('discord.js');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { COLORS } = require('../utils/embeds');

const STAR = '\u2B50';
const MAX_POSTS = 500;
const chains = new Map(); // idMessage -> promesse en cours : évite deux publications du même message si les étoiles arrivent en rafale

function serialize(key, task) {
    const next = (chains.get(key) || Promise.resolve()).catch(() => {}).then(task);
    chains.set(key, next);
    return next.finally(() => { if (chains.get(key) === next) chains.delete(key); });
}

// Étoiles valables : celles des humains, sans l'auteur du message lui-même.
async function countStars(reaction, message) {
    if (reaction.count > 100) return reaction.count - 1;
    const users = await reaction.users.fetch({ limit: 100 });
    return users.filter((user) => !user.bot && user.id !== message.author?.id).size;
}

function buildPost(message, count) {
    const embed = new EmbedBuilder()
        .setColor(COLORS.warning)
        .setAuthor({ name: message.member?.displayName || message.author.username, iconURL: message.author.displayAvatarURL() })
        .addFields({ name: 'Message d\'origine', value: `[Aller au message](${message.url})` })
        .setTimestamp(message.createdAt);
    if (message.content) embed.setDescription(message.content.slice(0, 2000));
    const image = [...message.attachments.values()].find((file) => file.contentType?.startsWith('image/'));
    if (image) embed.setImage(image.url);
    return { content: `${STAR} **${count}** dans <#${message.channelId}>`, embeds: [embed], allowedMentions: { parse: [] } };
}

async function updateStar(reaction) {
    if (reaction.partial) await reaction.fetch();
    const message = reaction.message.partial ? await reaction.message.fetch() : reaction.message;
    const guild = message.guild;
    if (!guild || reaction.emoji.name !== STAR) return false;

    const config = getGuildConfig(guild.id);
    const board = config.starboard;
    if (!config.isPro || !board.enabled || !board.channelId) return false;
    if (message.channelId === board.channelId || message.channel?.nsfw) return false;
    const target = guild.channels.cache.get(board.channelId);
    if (!target?.isTextBased()) return false;

    return serialize(message.id, async () => {
        const count = await countStars(reaction, message);
        const known = board.posts[message.id];
        if (!known && count < board.threshold) return false;

        if (known) {
            known.count = count;
            const post = await target.messages.fetch(known.postId).catch(() => null);
            if (post) await post.edit(buildPost(message, count)).catch(() => {});
            else if (count >= board.threshold) delete board.posts[message.id];
        }
        if (!board.posts[message.id] && count >= board.threshold) {
            const sent = await target.send(buildPost(message, count)).catch(() => null);
            if (!sent) return false;
            board.posts[message.id] = { postId: sent.id, count };
            const ids = Object.keys(board.posts);
            for (const old of ids.slice(0, Math.max(0, ids.length - MAX_POSTS))) delete board.posts[old];
        }
        saveGuildConfig(guild.id);
        return true;
    });
}

module.exports = { updateStar, buildPost, countStars, STAR, MAX_POSTS };
