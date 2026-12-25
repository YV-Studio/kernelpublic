'use strict';

const { ChannelType } = require('discord.js');
const { time } = require('../config');
const { getGuildConfig } = require('../storage/guildConfig');
const { getMemberBreakdown } = require('../utils/memberStats');
const logger = require('../utils/logger');

// Discord limite le renommage d'un salon à 2 fois par 10 minutes. Les demandes rapprochées sont
// regroupées : la première s'exécute tout de suite, les suivantes déclenchent une seule mise à jour
// à la fin de la fenêtre, de sorte que le compteur ne reste jamais périmé.
function createThrottledUpdater(task, intervalMs) {
    const states = new Map(); // guildId -> { lastRun, timer }

    return function request(guild) {
        const state = states.get(guild.id) || { lastRun: 0, timer: null };
        states.set(guild.id, state);
        if (state.timer) return;

        const wait = Math.max(0, state.lastRun + intervalMs - Date.now());
        state.timer = setTimeout(async () => {
            state.timer = null;
            state.lastRun = Date.now();
            try {
                await task(guild);
            } catch (error) {
                logger.error('counters', `Mise à jour du compteur impossible (${guild.name})`, error);
            }
        }, wait);
    };
}

async function renameIfChanged(channel, name) {
    if (channel.name !== name) await channel.setName(name);
}

async function refreshMemberGoal(guild) {
    const config = getGuildConfig(guild.id);
    const channel = config.goalChannelId && guild.channels.cache.get(config.goalChannelId);
    if (!channel) return;

    const { humans } = await getMemberBreakdown(guild, 0);
    const nextGoal = Math.floor(humans / 50) * 50 + 50;
    await renameIfChanged(channel, `Objectif : ${humans}/${nextGoal}`);
}

async function refreshVoiceCount(guild) {
    const config = getGuildConfig(guild.id);
    const channel = config.voiceCounterChannelId && guild.channels.cache.get(config.voiceCounterChannelId);
    if (!channel) return;

    const excludedRoleId = config.voiceCounterExcludedRoleId;
    const count = guild.channels.cache
        .filter((c) => c.type === ChannelType.GuildVoice && c.id !== channel.id)
        .reduce((total, voice) => total + voice.members.filter((member) =>
            !member.user.bot && !(excludedRoleId && member.roles.cache.has(excludedRoleId))).size, 0);
    await renameIfChanged(channel, `En vocal : ${count}`);
}

const updateMemberCount = createThrottledUpdater(refreshMemberGoal, 5 * time.MINUTE);
const updateVoiceCount = createThrottledUpdater(refreshVoiceCount, 5 * time.MINUTE);

module.exports = { updateMemberCount, updateVoiceCount };
