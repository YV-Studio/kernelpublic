'use strict';

const client = require('../client');
const { getGuildConfig } = require('../storage/guildConfig');
const logger = require('../utils/logger');

// Clé de comparaison d'un emoji : l'ID pour un emoji personnalisé, sinon le caractère sans
// sélecteur de variation (qui diffère selon la façon dont l'emoji a été saisi).
function emojiKeyFromString(value) {
    const custom = /^<a?:\w+:(\d+)>$/.exec(value.trim());
    if (custom) return custom[1];
    return value.trim().replace(/\uFE0F/g, '');
}

function emojiKeyFromReaction(reaction) {
    return reaction.emoji.id || (reaction.emoji.name || '').replace(/\uFE0F/g, '');
}

// Résout l'emoji enregistré d'une liaison vers la réaction correspondante d'un message.
function findReaction(message, storedEmoji) {
    const key = emojiKeyFromString(storedEmoji);
    return message.reactions.cache.find((reaction) => emojiKeyFromReaction(reaction) === key) || null;
}

async function handleReactionRole(reaction, user, add) {
    if (user.bot) return;
    if (reaction.partial) {
        try {
            await reaction.fetch();
        } catch {
            return;
        }
    }
    const guild = reaction.message.guild;
    if (!guild) return;

    const bindings = getGuildConfig(guild.id).reactionRoles[reaction.message.id];
    if (!bindings || bindings.length === 0) return;

    const key = emojiKeyFromReaction(reaction);
    const binding = bindings.find((b) => emojiKeyFromString(b.emoji) === key);
    if (!binding) return;

    const role = guild.roles.cache.get(binding.roleId);
    const member = await guild.members.fetch(user.id).catch(() => null);
    if (!role || !member) return;

    try {
        if (add) await member.roles.add(role);
        else await member.roles.remove(role);
    } catch (error) {
        logger.warn('reactionrole', `Attribution du rôle ${role.name} impossible (${add ? 'ajout' : 'retrait'})`, error);
    }
}

// Récupère tous les utilisateurs ayant réagi (l'API renvoie au plus 100 résultats par appel).
async function fetchAllReactionUsers(reaction) {
    const users = [];
    let after;
    for (;;) {
        const batch = await reaction.users.fetch({ limit: 100, after });
        if (batch.size === 0) break;
        users.push(...batch.values());
        after = batch.last().id;
        if (batch.size < 100) break;
    }
    return users;
}

// Au démarrage : rattrape les réactions posées pendant que le bot était hors ligne.
async function syncReactionRoles() {
    for (const guild of client.guilds.cache.values()) {
        const config = getGuildConfig(guild.id);
        for (const [messageId, bindings] of Object.entries(config.reactionRoles)) {
            const channelId = config.reactionRoleChannels[messageId];
            if (!channelId || bindings.length === 0) continue;

            try {
                const channel = await guild.channels.fetch(channelId).catch(() => null);
                const message = await channel?.messages.fetch(messageId).catch(() => null);
                if (!message) continue;

                for (const binding of bindings) {
                    const role = guild.roles.cache.get(binding.roleId);
                    const reaction = findReaction(message, binding.emoji);
                    if (!role || !reaction) continue;

                    for (const user of await fetchAllReactionUsers(reaction)) {
                        if (user.bot) continue;
                        const member = await guild.members.fetch(user.id).catch(() => null);
                        if (member && !member.roles.cache.has(role.id)) {
                            await member.roles.add(role).catch((error) => logger.warn('reactionrole', `Synchronisation impossible (${member.user.tag})`, error));
                        }
                    }
                }
            } catch (error) {
                logger.error('reactionrole', `Synchronisation du message ${messageId} impossible`, error);
            }
        }
    }
}

module.exports = { emojiKeyFromString, findReaction, handleReactionRole, syncReactionRoles };
