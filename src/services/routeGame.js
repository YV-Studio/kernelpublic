'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { addCoins, getBalance } = require('../utils/coins');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

const DOUBLE_POST_PENALTY = 20;
const WRONG_NUMBER_PENALTY = 15;
const RECORD_BONUS = 2;
const COINS_PER_NUMBER = 1;

// Paliers triés par objectif croissant, avec un numéro d'étape attribué automatiquement.
function getSortedPaliers(config) {
    return [...config.routePaliers]
        .sort((a, b) => a.goal - b.goal)
        .map((palier, index) => ({ ...palier, step: index + 1 }));
}

// Progression d'un membre. L'objectif du dernier palier atteint est mémorisé (et non un numéro
// d'étape) : ajouter un palier plus tard ne décale donc jamais la progression des membres.
function getProgress(config, userId) {
    const existing = config.routeProgress[userId] || { totalCounted: 0 };
    if (existing.lastGoal === undefined) {
        // Migration depuis l'ancien format { step, totalCounted }.
        const sorted = getSortedPaliers(config);
        existing.lastGoal = existing.step > 0 ? (sorted[existing.step - 1]?.goal ?? 0) : 0;
    }
    config.routeProgress[userId] = existing;
    return existing;
}

function stepOf(progress, paliers) {
    return paliers.filter((palier) => palier.goal <= progress.lastGoal).length;
}

async function announcePalier(guild, config, userId, palier, nextPalier, count) {
    const channel = guild.channels.cache.get(config.routeChannelId);
    if (!channel) return;
    const member = guild.members.cache.get(userId);

    await channel.send({ embeds: [
        new EmbedBuilder()
            .setTitle(`Route de l'Infini - Palier ${palier.step} débloqué`)
            .setDescription(
                `<@${userId}> vient de décrocher **${palier.title}**.\n\n` +
                (palier.description ? `*${palier.description}*\n\n` : '') +
                `**+${palier.coins} pièces** (solde : ${getBalance(config, userId)} pièces)\n` +
                (nextPalier
                    ? `\nProchain palier : atteindre **${nextPalier.goal}** pour décrocher **${nextPalier.title}**.`
                    : '\nTu as atteint le dernier palier connu.')
            )
            .setColor(COLORS.gold)
            .setThumbnail(member?.displayAvatarURL() || null)
            .setFooter({ text: `Compteur actuel : ${count}` })
            .setTimestamp(),
    ] }).catch(() => {});
}

async function checkRouteProgress(guild, userId, count) {
    const config = getGuildConfig(guild.id);
    const progress = getProgress(config, userId);
    progress.totalCounted += 1;

    const paliers = getSortedPaliers(config);
    const achieved = paliers.filter((palier) => palier.goal > progress.lastGoal && count >= palier.goal);
    for (const palier of achieved) {
        progress.lastGoal = palier.goal;
        addCoins(config, userId, palier.coins);
        await announcePalier(guild, config, userId, palier, paliers.find((p) => p.step === palier.step + 1), count);
    }
    saveGuildConfig(guild.id);
}

// Traite un message envoyé dans le salon de la Route de l'Infini (compteur collaboratif).
async function handleRouteMessage(message, config) {
    const text = message.content.trim();
    const number = Number.parseInt(text, 10);
    if (Number.isNaN(number) || text !== String(number)) return; // messages non numériques ignorés

    const state = config.routeState;
    const userId = message.author.id;
    const save = () => saveGuildConfig(message.guild.id);

    if (state.lastUserId === userId) {
        state.count = 0;
        state.lastUserId = null;
        const balance = addCoins(config, userId, -DOUBLE_POST_PENALTY);
        save();
        await message.reply(`**Tu ne peux pas compter deux fois de suite.** Retour à **0**.\n-${DOUBLE_POST_PENALTY} pièces (solde : **${balance}**)`).catch(() => {});
        return;
    }

    if (number !== state.count + 1) {
        const expected = state.count + 1;
        state.count = 0;
        state.lastUserId = null;
        const balance = addCoins(config, userId, -WRONG_NUMBER_PENALTY);
        save();
        await message.reply(`**Mauvais chiffre.** Il fallait **${expected}**, tu as écrit **${number}**. Retour à **0**.\n-${WRONG_NUMBER_PENALTY} pièces (solde : **${balance}**)`).catch(() => {});
        return;
    }

    state.count = number;
    state.lastUserId = userId;
    let balance = addCoins(config, userId, COINS_PER_NUMBER);

    let isRecord = false;
    if (number > state.record) {
        state.record = number;
        balance = addCoins(config, userId, RECORD_BONUS);
        isRecord = true;
    }
    save();

    await checkRouteProgress(message.guild, userId, number);

    if (number % 50 === 0) {
        const nextPalier = getSortedPaliers(config).find((palier) => palier.goal > number);
        await message.channel.send({ embeds: [
            new EmbedBuilder()
                .setTitle('Route de l\'Infini')
                .setDescription(
                    `**${number}** atteint.${isRecord ? `\n**Nouveau record. +${RECORD_BONUS} pièces de bonus.**` : ''}\n\n` +
                    `Record : **${state.record}**\n` +
                    `+${COINS_PER_NUMBER} pièce pour <@${userId}> (solde : **${balance}**)` +
                    (nextPalier ? `\n\nProchain palier : **${nextPalier.goal}** - *${nextPalier.title}*` : '')
                )
                .setColor('#FF6600')
                .setTimestamp(),
        ] }).catch(() => {});
    } else if (isRecord) {
        await message.channel.send(`Record **${number}**. +${RECORD_BONUS} pièces de bonus pour <@${userId}> (solde : **${balance}**).`).catch(() => {});
    }
}

module.exports = {
    getSortedPaliers, getProgress, stepOf, checkRouteProgress, handleRouteMessage,
    penalties: { DOUBLE_POST_PENALTY, WRONG_NUMBER_PENALTY },
};
