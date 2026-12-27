'use strict';

const { Events, EmbedBuilder } = require('discord.js');
const client = require('../client');
const { COLORS } = require('../utils/embeds');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { noteMemberLeft } = require('../services/privacy');
const { registerJoin, triggerLock } = require('../services/antiRaid');
const { assignAutoRoles } = require('../services/autoRoles');
const { buildWelcomeEmbed, buildGoodbyeEmbed } = require('../services/greetings');
const { updateMemberCount } = require('../services/counters');
const { sendLog } = require('../services/modLog');
const { rejectYoungDuringRaid } = require('../services/verification');
const { countDaily } = require('../services/dailyStats');
const { trackJoin, trackLeave } = require('../services/invites');
const logger = require('../utils/logger');

async function sendGreeting(guild, channelId, embed) {
    const channel = channelId && guild.channels.cache.get(channelId);
    if (channel?.isTextBased()) await channel.send({ embeds: [embed] }).catch(() => {});
}

async function onMemberAdd(member) {
    const { guild } = member;
    const config = getGuildConfig(guild.id);

    if (!member.user.bot) {
        delete config.leftMembers[member.id]; // revenu avant la suppression de ses données
        countDaily(config, 'joins');
        saveGuildConfig(guild.id);
    }
    trackJoin(member); // en arrière-plan : la file ne doit pas retarder l'anti-raid

    if (config.isPro && registerJoin(guild.id, config)) {
        const locked = await triggerLock(guild, config);
        if (locked) {
            await sendLog(guild, new EmbedBuilder()
                .setTitle('Anti-raid déclenché')
                .setDescription(
                    `**${config.antiRaid.joinThreshold} arrivées ou plus** en moins de ${config.antiRaid.joinWindowSec}s.\n` +
                    `Salons textuels verrouillés pour **${config.antiRaid.lockMinutes} minutes**.`
                )
                .setColor(COLORS.danger)
                .setTimestamp());
        }
    }

    if (await rejectYoungDuringRaid(member, config)) return; // compte trop récent pendant un raid : expulsé, rien d'autre à faire

    await assignAutoRoles(member);

    if (config.isPro && !member.user.bot) {
        await sendGreeting(guild, config.welcomeChannelId, buildWelcomeEmbed(guild, member.user, config, config.welcomeMessage));
    }
    updateMemberCount(guild);
}

async function onMemberRemove(member) {
    const { guild } = member;
    const config = getGuildConfig(guild.id);
    if (!member.user.bot) {
        noteMemberLeft(config, member.id);
        countDaily(config, 'leaves');
        trackLeave(config, member.id);
        saveGuildConfig(guild.id);
    }

    if (config.isPro && !member.user.bot) {
        await sendGreeting(guild, config.goodbyeChannelId, buildGoodbyeEmbed(guild, member.user, config, config.goodbyeMessage));
    }
    updateMemberCount(guild);
}

client.on(Events.GuildMemberAdd, (member) => {
    onMemberAdd(member).catch((error) => logger.error('member', `Arrivée de ${member.user.tag} mal traitée`, error));
});

client.on(Events.GuildMemberRemove, (member) => {
    onMemberRemove(member).catch((error) => logger.error('member', 'Départ mal traité', error));
});
