'use strict';

const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const client = require('../client');
const { limits } = require('../config');
const { COLORS } = require('../utils/embeds');
const { shuffle } = require('../utils/text');
const { setLongTimeout, clearLongTimeout } = require('../utils/timers');
const logger = require('../utils/logger');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { getPrefix, localizeText } = require('../prefix/prefixes');

const JOIN_BUTTON_ID = 'giveaway_join';
const timers = new Map(); // messageId -> handle

function pickWinners(participants, count, excluded = []) {
    const pool = participants.filter((id) => !excluded.includes(id));
    return shuffle(pool.length > 0 ? pool : participants).slice(0, count);
}

function buildMessage(entry) {
    const endsAtSec = Math.floor(entry.endsAt / 1000);
    const embed = new EmbedBuilder().setTimestamp(entry.endsAt);

    if (entry.ended) {
        const winners = entry.winners.length > 0 ? entry.winners.map((id) => `<@${id}>`).join(', ') : 'Aucun participant';
        embed.setTitle('GIVEAWAY TERMINÉ')
            .setDescription(
                `**Lot :** ${entry.prize}\n` +
                `**Gagnant(s) :** ${winners}\n` +
                `**Participants :** ${entry.participants.length}\n\n` +
                'Merci à tous les participants.'
            )
            .setColor(COLORS.gold);
        return { embeds: [embed], components: [] };
    }

    embed.setTitle('GIVEAWAY')
        .setDescription(
            'Clique sur le bouton ci-dessous pour participer (un second clic annule ta participation).\n\n' +
            `**Lot :** ${entry.prize}\n` +
            `**Gagnants :** ${entry.winnerCount}\n` +
            `**Fin :** <t:${endsAtSec}:R> (<t:${endsAtSec}:f>)\n` +
            `**Organisé par :** ${entry.hostedBy ? `<@${entry.hostedBy}>` : 'un membre'}`
        )
        .setColor('#FF007F');

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(JOIN_BUTTON_ID).setLabel('Participer').setStyle(ButtonStyle.Primary)
    );
    return { embeds: [embed], components: [row] };
}

function pruneEnded(config) {
    const ended = config.giveaways.filter((g) => g.ended).sort((a, b) => b.endsAt - a.endsAt);
    const keep = new Set(ended.slice(0, limits.endedGiveaways).map((g) => g.messageId));
    config.giveaways = config.giveaways.filter((g) => !g.ended || keep.has(g.messageId));
}

function schedule(guildId, entry) {
    clearLongTimeout(timers.get(entry.messageId));
    timers.set(entry.messageId, setLongTimeout(() => {
        const guild = client.guilds.cache.get(guildId);
        if (!guild) return;
        endGiveaway(guild, entry.messageId).catch((error) => logger.error('giveaway', `Fin du giveaway ${entry.messageId} impossible`, error));
    }, entry.endsAt - Date.now()));
}

async function startGiveaway({ channel, durationMs, prize, host, winnerCount }) {
    const entry = {
        messageId: null,
        channelId: channel.id,
        prize,
        winnerCount,
        endsAt: Date.now() + durationMs,
        hostedBy: host.id,
        participants: [],
        winners: [],
        ended: false,
    };

    const message = await channel.send(buildMessage(entry));
    entry.messageId = message.id;

    const config = getGuildConfig(channel.guild.id);
    config.giveaways.push(entry);
    saveGuildConfig(channel.guild.id);
    schedule(channel.guild.id, entry);
    return message;
}

// Termine un giveaway (immédiatement ou à l'échéance). Idempotent : un giveaway déjà terminé est ignoré.
async function endGiveaway(guild, messageId) {
    const config = getGuildConfig(guild.id);
    const entry = config.giveaways.find((g) => g.messageId === messageId && !g.ended);
    if (!entry) return false;

    clearLongTimeout(timers.get(messageId));
    timers.delete(messageId);

    entry.ended = true;
    entry.endsAt = Math.min(entry.endsAt, Date.now());
    entry.winners = pickWinners(entry.participants, entry.winnerCount);
    pruneEnded(config);
    saveGuildConfig(guild.id);

    const channel = guild.channels.cache.get(entry.channelId);
    if (!channel) return true;

    const message = await channel.messages.fetch(messageId).catch(() => null);
    if (message) await message.edit(buildMessage(entry)).catch(() => {});

    if (entry.winners.length === 0) {
        await channel.send(`Le giveaway **${entry.prize}** est terminé : aucun participant.`).catch(() => {});
    } else {
        const mentions = entry.winners.map((id) => `<@${id}>`).join(', ');
        await channel.send(
            `Félicitations ${mentions} ! Vous remportez **${entry.prize}**.\n` +
            localizeText(`Utilise \`k!giveaway reroll\` avec l'ID \`${messageId}\` pour tirer un nouveau gagnant.`, getPrefix(guild.id))
        ).catch(() => {});
    }
    return true;
}

// Tire un nouveau gagnant parmi les participants d'un giveaway terminé (hors gagnants actuels si possible).
function rerollGiveaway(guildId, messageId) {
    const config = getGuildConfig(guildId);
    const entry = config.giveaways.find((g) => g.messageId === messageId && g.ended);
    if (!entry || entry.participants.length === 0) return null;
    const [winner] = pickWinners(entry.participants, 1, entry.winners);
    entry.winners.push(winner);
    saveGuildConfig(guildId);
    return winner;
}

function listActive(guildId) {
    return getGuildConfig(guildId).giveaways.filter((g) => !g.ended);
}

// Gère le clic sur le bouton "Participer". Retourne true si l'interaction a été traitée.
async function handleJoin(interaction) {
    if (!interaction.isButton() || interaction.customId !== JOIN_BUTTON_ID) return false;

    const config = getGuildConfig(interaction.guild.id);
    const entry = config.giveaways.find((g) => g.messageId === interaction.message.id);
    if (!entry || entry.ended || entry.endsAt <= Date.now()) {
        await interaction.reply({ content: 'Ce giveaway est terminé.', flags: 64 });
        return true;
    }

    const userId = interaction.user.id;
    const index = entry.participants.indexOf(userId);
    if (index === -1) entry.participants.push(userId);
    else entry.participants.splice(index, 1);
    saveGuildConfig(interaction.guild.id);

    await interaction.reply({
        content: index === -1
            ? `Participation enregistrée (${entry.participants.length} participant(s)).`
            : 'Participation annulée.',
        flags: 64,
    });
    return true;
}

// Au démarrage : reprend les giveaways interrompus par un redémarrage.
async function resumeGiveaways() {
    for (const guild of client.guilds.cache.values()) {
        for (const entry of listActive(guild.id)) {
            if (entry.endsAt <= Date.now()) {
                await endGiveaway(guild, entry.messageId).catch((error) => logger.error('giveaway', 'Reprise impossible', error));
            } else {
                schedule(guild.id, entry);
                logger.info('giveaway', `Giveaway repris : "${entry.prize}" (fin dans ${Math.round((entry.endsAt - Date.now()) / 60000)} min)`);
            }
        }
    }
}

module.exports = { startGiveaway, endGiveaway, rerollGiveaway, listActive, handleJoin, resumeGiveaways };
