'use strict';

const { ChannelType, Events, EmbedBuilder, GatewayDispatchEvents } = require('discord.js');
const client = require('../client');
const { COLORS } = require('../utils/embeds');
const { isTrusted } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig, touchGuildConfig } = require('../storage/guildConfig');
const { checkSpamFlood } = require('../services/antiSpam');
const { enforceBasicRules, enforceKeywordRules } = require('../services/autoMod');
const { enforceAbuseRules } = require('../services/abuse');
const { ignoreDeletion } = require('../services/journal');
const { awardChatLevels } = require('../services/levels');
const { relayMessage } = require('../services/interserveur');
const { handleRouteMessage } = require('../services/routeGame');
const { sendLog, recordCase, markBotAction } = require('../services/modLog');
const { antiSpam, PREFIX } = require('../config');
const { handlePrefixCommand, splitInvocation } = require('../prefix/dispatcher');
const { isOptedOut } = require('../services/privacy');
const { countDaily } = require('../services/dailyStats');
const logger = require('../utils/logger');

// Supprime les messages d'une série de spam (en groupe par salon quand c'est possible).
async function deleteSpamMessages(message, list) {
    const byChannel = new Map();
    for (const { id } of list) ignoreDeletion(id);
    for (const { id, channelId } of list) byChannel.set(channelId, [...(byChannel.get(channelId) || []), id]);
    for (const [channelId, ids] of byChannel) {
        const channel = message.guild.channels.cache.get(channelId);
        if (!channel?.messages) continue;
        if (ids.length > 1) await channel.bulkDelete(ids, true).catch(() => {});
        else await channel.messages.delete(ids[0]).catch(() => {});
    }
    if (!byChannel.has(message.channel.id)) await message.delete().catch(() => {});
}

// Une série de spam = tous ses messages supprimés, mais UN seul avertissement, UN seul cas et UN seul log.
// La récidive en 10 minutes donne un timeout : 2e série 5 min, 3e série et suivantes 30 min.
async function handleSpam(message, config, member, result) {
    await deleteSpamMessages(message, result.messages);
    if (!result.first) return;

    const label = result.kind === 'spam' ? 'spam' : 'flood';
    let muted = 0;
    if (result.strikes >= 2) {
        muted = antiSpam.muteMinutes[Math.min(result.strikes - 2, antiSpam.muteMinutes.length - 1)];
        markBotAction(message.guild.id, 'mute', message.author.id);
        if (!member.moderatable || !await member.timeout(muted * 60 * 1000, `Anti-${label} : récidive (série n°${result.strikes})`).then(() => true, () => false)) muted = 0;
    }

    const notice = await message.channel.send(muted
        ? `${message.author}, tu as été mis en timeout ${muted} min : merci d'arrêter le ${label}.`
        : `${message.author}, merci de ne pas faire de ${label}.`).catch(() => null);
    if (notice) setTimeout(() => notice.delete().catch(() => {}), 5000);

    const reason = `Anti-${label} : ${result.messages.length} message(s) supprimé(s)${result.strikes >= 2 ? ` (série n°${result.strikes} en 10 min)` : ''}`;
    const caseNumber = recordCase(message.guild.id, { type: 'automod', userId: message.author.id, moderatorId: 'AUTO', reason });
    if (muted) recordCase(message.guild.id, { type: 'mute', userId: message.author.id, moderatorId: 'AUTO', reason: `Anti-${label} : timeout ${muted} min (récidive)` });
    await sendLog(message.guild, new EmbedBuilder()
        .setTitle(`Anti-${label} - Cas #${caseNumber}`)
        .setDescription(`${message.author} dans ${message.channel} : ${result.messages.length} message(s) supprimé(s)${muted ? `, timeout ${muted} min` : ''}.`)
        .setColor(COLORS.warning)
        .setTimestamp());
}

async function onMessage(message) {
    if (!message.guildId && message.partial) {
        message = await message.fetch().catch((error) => {
            logger.warn('messages', `Message privé non récupérable (code ${error.code ?? 'inconnu'})`);
            return null;
        });
        if (!message) return;
    }
    if (!message.author || message.author.bot || message.webhookId) return;

    // Message privé au bot : seules les commandes qui n'ont pas besoin d'un serveur répondent (voir src/prefix/dm.js).
    if (!message.guild) {
        if (!message.content) return;
        await handlePrefixCommand(message, null);
        return;
    }

    const config = getGuildConfig(message.guild.id);
    const member = message.member || await message.guild.members.fetch(message.author.id).catch(() => null);
    if (!member) return;

    // 1. Modération : elle passe avant tout le reste, pour qu'un message supprimé ne rapporte
    //    ni XP ni statistiques et ne soit jamais relayé vers un autre serveur.
    const isAdmin = isTrusted(member, message.guild.id);
    if (config.antiSpam && !isAdmin) {
        const spam = checkSpamFlood(message);
        if (spam) return handleSpam(message, config, member, spam);
    }
    if (await enforceBasicRules(message, config, member)) return;

    if (config.isPro && !isAdmin) {
        if (await enforceAbuseRules(message, config, member)) return;
        const result = await enforceKeywordRules(message, config, member);
        if (result) {
            saveGuildConfig(message.guild.id);
            const detail = {
                warn: 'Ce mot est interdit ici.',
                serious_warn: 'Dernier avertissement : continue et tu seras sanctionné.',
                mute: 'Tu as été rendu muet 10 minutes pour infractions répétées.',
            }[result.action];
            const notice = await message.channel.send(`${message.author}, ${detail} (infraction ${result.strikes})`).catch(() => null);
            if (notice) setTimeout(() => notice.delete().catch(() => {}), 6000);
            return;
        }
    }

    // 2. Commande : exécutée avant les statistiques, l'XP, le compteur et le relais interserveur,
    //    pour qu'un message de commande ne soit ni compté, ni récompensé, ni relayé.
    if (await handlePrefixCommand(message, member)) return;

    // 3. Statistiques
    if (!isOptedOut(message.author.id)) {
        config.messageCount[message.author.id] = (config.messageCount[message.author.id] || 0) + 1;
        countDaily(config, 'messages');
        touchGuildConfig(message.guild.id);
    }

    // 4. Route de l'Infini : le salon dédié ne sert qu'au compteur
    if (config.routeChannelId && message.channel.id === config.routeChannelId) {
        return handleRouteMessage(message, config);
    }

    // 5. Fonctionnalités Pro
    if (config.isPro) {
        if (await awardChatLevels(message, member, config)) touchGuildConfig(message.guild.id);
        await relayMessage(message);
    }
}

// discord.js peut ignorer le premier MP si Discord omet channel_type et que le canal est inconnu.
// Vérifier le canal auprès de Discord avant de remettre le paquet dans le traitement normal.
client.on(Events.Raw, async ({ t, d }) => {
    if (t !== GatewayDispatchEvents.MessageCreate || d.guild_id || d.channel_type !== undefined ||
        d.webhook_id || !d.author || d.author.bot || client.channels.cache.has(d.channel_id)) return;
    const command = splitInvocation(d.content ?? '', PREFIX, client.user?.id);
    if (command?.name.toLowerCase() !== 'dashboard') return;
    try {
        const channel = await client.channels.fetch(d.channel_id);
        if (channel?.type === ChannelType.DM && channel.recipientId === d.author.id) {
            client.actions.MessageCreate.handle(d);
        }
    } catch (error) {
        logger.warn('dashboard', `Réception du MP impossible (code ${error.code ?? 'inconnu'})`);
    }
});

client.on(Events.MessageCreate, (message) => {
    onMessage(message).catch((error) => logger.error('message', `Traitement d'un message impossible (${message.guild?.name})`, error));
});

module.exports = { onMessage, handleSpam };
