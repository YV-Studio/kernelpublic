'use strict';

const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const client = require('../client');
const { COLORS } = require('../utils/embeds');
const { progressBar } = require('../utils/text');
const { setLongTimeout, clearLongTimeout } = require('../utils/timers');
const logger = require('../utils/logger');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

const VOTE_PREFIX = 'poll_vote_';
const MAX_CHOICES = 9;
const timers = new Map(); // messageId -> handle

function tally(poll) {
    const counts = poll.choices.map(() => 0);
    for (const choiceIndex of Object.values(poll.votes)) counts[choiceIndex] += 1;
    return counts;
}

function buildMessage(poll, closed = false) {
    const counts = tally(poll);
    const total = counts.reduce((sum, n) => sum + n, 0);
    const top = Math.max(0, ...counts);

    const lines = poll.choices.map((choice, i) => {
        const percent = total === 0 ? 0 : Math.round((counts[i] / total) * 100);
        const leader = closed && top > 0 && counts[i] === top ? ' (gagnant)' : '';
        return `**${i + 1}.** ${choice}${leader}\n${progressBar(total === 0 ? 0 : counts[i] / total, 10)} ${counts[i]} vote(s) - ${percent} %`;
    });

    const embed = new EmbedBuilder()
        .setTitle(`${closed ? 'Sondage terminé' : 'Sondage'} : ${poll.question}`)
        .setDescription(lines.join('\n\n'))
        .setColor(closed ? COLORS.danger : COLORS.success)
        .setFooter({ text: `Par ${poll.creatorTag} - ${total} vote(s)` })
        .setTimestamp();
    if (!closed && poll.endsAt) {
        embed.addFields({ name: 'Fermeture automatique', value: `<t:${Math.floor(poll.endsAt / 1000)}:R>` });
    }
    if (closed) return { embeds: [embed], components: [] };

    const buttons = poll.choices.map((_, i) =>
        new ButtonBuilder().setCustomId(`${VOTE_PREFIX}${i}`).setLabel(String(i + 1)).setStyle(ButtonStyle.Secondary));
    const rows = [];
    for (let i = 0; i < buttons.length; i += 5) rows.push(new ActionRowBuilder().addComponents(buttons.slice(i, i + 5)));
    return { embeds: [embed], components: rows };
}

function schedule(guildId, poll) {
    clearLongTimeout(timers.get(poll.messageId));
    timers.set(poll.messageId, setLongTimeout(() => {
        const guild = client.guilds.cache.get(guildId);
        if (!guild) return;
        closePoll(guild, poll.messageId).catch((error) => logger.error('poll', `Fermeture du sondage ${poll.messageId} impossible`, error));
    }, poll.endsAt - Date.now()));
}

async function createPoll({ channel, creator, question, choices, durationMinutes }) {
    const poll = {
        messageId: null,
        channelId: channel.id,
        creatorId: creator.id,
        creatorTag: creator.tag,
        question,
        choices,
        votes: {},
        endsAt: durationMinutes ? Date.now() + durationMinutes * 60 * 1000 : null,
    };
    const message = await channel.send(buildMessage(poll));
    poll.messageId = message.id;

    getGuildConfig(channel.guild.id).polls.push(poll);
    saveGuildConfig(channel.guild.id);
    if (poll.endsAt) schedule(channel.guild.id, poll);
    return poll;
}

function findPoll(guildId, messageId) {
    return getGuildConfig(guildId).polls.find((poll) => poll.messageId === messageId) || null;
}

// Ferme un sondage : les résultats sont calculés depuis les votes enregistrés.
async function closePoll(guild, messageId) {
    const config = getGuildConfig(guild.id);
    const poll = config.polls.find((p) => p.messageId === messageId);
    if (!poll) return false;

    clearLongTimeout(timers.get(messageId));
    timers.delete(messageId);
    config.polls = config.polls.filter((p) => p.messageId !== messageId);
    saveGuildConfig(guild.id);

    const channel = guild.channels.cache.get(poll.channelId);
    const message = await channel?.messages.fetch(messageId).catch(() => null);
    if (!message) return false;
    await message.edit(buildMessage(poll, true)).catch(() => {});
    return true;
}

// Gère un clic de vote. Retourne true si l'interaction a été traitée.
async function handleVote(interaction) {
    if (!interaction.isButton() || !interaction.customId.startsWith(VOTE_PREFIX)) return false;

    const poll = findPoll(interaction.guild.id, interaction.message.id);
    if (!poll) {
        await interaction.reply({ content: 'Ce sondage est terminé.', flags: 64 });
        return true;
    }

    const choiceIndex = Number.parseInt(interaction.customId.slice(VOTE_PREFIX.length), 10);
    if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= poll.choices.length) return true;

    if (poll.votes[interaction.user.id] === choiceIndex) delete poll.votes[interaction.user.id];
    else poll.votes[interaction.user.id] = choiceIndex;
    saveGuildConfig(interaction.guild.id);

    await interaction.update(buildMessage(poll));
    return true;
}

function resumePolls() {
    for (const guild of client.guilds.cache.values()) {
        for (const poll of getGuildConfig(guild.id).polls) {
            if (!poll.endsAt) continue;
            if (poll.endsAt <= Date.now()) closePoll(guild, poll.messageId).catch(() => {});
            else schedule(guild.id, poll);
        }
    }
}

module.exports = { MAX_CHOICES, createPoll, closePoll, findPoll, handleVote, resumePolls };
