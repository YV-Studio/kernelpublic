'use strict';

// Suivi des invitations : Discord ne dit pas quelle invitation un membre a utilisée. On compare donc le nombre
// d'utilisations avant et après chaque arrivée. En cas de doute, on dit « inconnue » : jamais de supposition.

const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { isOptedOut } = require('./privacy');
const logger = require('../utils/logger');

const VANITY = '(lien personnalisé)';
const SPENT_WINDOW_MS = 10_000; // Discord supprime une invitation épuisée juste avant ou après l'arrivée
const MAX_WAITING = 20;         // arrivée massive : au-delà, on n'interroge plus Discord

const known = new Map();   // guildId -> Map(code -> { uses, maxUses, inviterId, expiresAt, deletedAt })
const queues = new Map();  // guildId -> { tail, waiting } : une arrivée à la fois

const entryOf = (invite) => ({
    uses: invite.uses || 0, maxUses: invite.maxUses || 0,
    inviterId: invite.inviterId || invite.inviter?.id || null, expiresAt: invite.expiresTimestamp || null,
});

async function fetchInvites(guild) {
    const invites = await guild.invites.fetch({ cache: false });
    const map = new Map([...invites.values()].map((invite) => [invite.code, entryOf(invite)]));
    if (guild.features?.includes('VANITY_URL')) {
        const vanity = await guild.fetchVanityData().catch(() => null);
        if (vanity) map.set(VANITY, { uses: vanity.uses || 0, maxUses: 0, inviterId: null, expiresAt: null });
    }
    return map;
}

// L'invitation utilisée entre deux relevés, ou null si aucune ou plusieurs sont possibles.
function findUsed(before, after, now = Date.now()) {
    const grown = [...after.keys()].filter((code) => after.get(code).uses > (before.get(code)?.uses ?? 0));
    const spent = [...before.keys()].filter((code) => {
        const { uses, maxUses, expiresAt, deletedAt } = before.get(code);
        return !after.has(code) && maxUses > 0 && uses === maxUses - 1
            && !(expiresAt && expiresAt <= now) && !(deletedAt && now - deletedAt > SPENT_WINDOW_MS);
    });
    const codes = [...grown, ...spent];
    return codes.length === 1 ? codes[0] : null;
}

async function refreshInvites(guild) {
    if (!getGuildConfig(guild.id).invites.enabled) return;
    try {
        known.set(guild.id, await fetchInvites(guild));
    } catch (error) {
        known.delete(guild.id);
        logger.warn('invites', `Invitations illisibles sur ${guild.name}`, error);
    }
}

// Au démarrage : relevé des invitations, puis oubli des membres partis pendant que le bot était éteint.
async function startInvites(guild) {
    const { invites } = getGuildConfig(guild.id);
    if (!invites.enabled) return;
    await refreshInvites(guild);
    const members = await guild.members.fetch().catch(() => null);
    const gone = members ? Object.keys(invites.joins).filter((id) => !members.has(id)) : [];
    for (const id of gone) delete invites.joins[id];
    if (gone.length) saveGuildConfig(guild.id);
}

function noteInviteCreated(invite) {
    known.get(invite.guild?.id)?.set(invite.code, entryOf(invite));
}
function noteInviteDeleted(invite) {
    const entry = known.get(invite.guild?.id)?.get(invite.code);
    if (entry) entry.deletedAt = Date.now();
}

function countInvited(config, inviterId) {
    return Object.values(config.invites.joins).filter((id) => id === inviterId).length;
}
function rankInviters(config, limit = 10) {
    const counts = new Map();
    for (const id of Object.values(config.invites.joins)) counts.set(id, (counts.get(id) || 0) + 1);
    return [...counts].map(([userId, count]) => ({ userId, count })).sort((a, b) => b.count - a.count).slice(0, limit);
}

async function handleJoin(member) {
    const { guild } = member;
    const config = getGuildConfig(guild.id);
    const before = known.get(guild.id);
    await refreshInvites(guild);
    const after = known.get(guild.id);
    const code = before && after ? findUsed(before, after) : null;
    // Deux arrivées presque en même temps avec la même invitation : on n'en compte qu'une ici, l'autre reste pour la suivante.
    if (code && after.has(code)) after.get(code).uses = (before.get(code)?.uses ?? 0) + 1;

    if (!guild.members.cache.has(member.id)) return; // déjà reparti
    const inviterId = code ? (after.get(code) || before.get(code)).inviterId : null;
    const inviter = inviterId && inviterId !== member.id && !isOptedOut(inviterId) && !isOptedOut(member.id) ? inviterId : null;
    if (inviter) {
        config.invites.joins[member.id] = inviter;
        saveGuildConfig(guild.id);
    }

    const channel = config.invites.channelId && guild.channels.cache.get(config.invites.channelId);
    if (!channel?.isTextBased()) return;
    const origin = inviter ? `invité par <@${inviter}> (${countInvited(config, inviter)} membre(s) invité(s) encore ici)`
        : code === VANITY ? 'avec le lien personnalisé du serveur' : 'invitation inconnue';
    await channel.send({ content: `<@${member.id}> est arrivé : ${origin}.`, allowedMentions: { parse: [] } }).catch(() => {});
}

function trackJoin(member) {
    const { guild } = member;
    if (member.user.bot || !getGuildConfig(guild.id).invites.enabled) return Promise.resolve();
    const queue = queues.get(guild.id) || { tail: Promise.resolve(), waiting: 0 };
    queues.set(guild.id, queue);
    if (queue.waiting >= MAX_WAITING) return Promise.resolve();
    queue.waiting += 1;
    queue.tail = queue.tail.then(() => handleJoin(member))
        .catch((error) => logger.warn('invites', 'Arrivée non suivie', error))
        .finally(() => { queue.waiting -= 1; });
    return queue.tail;
}

// Le classement ne compte que les membres encore présents.
function trackLeave(config, userId) {
    delete config.invites.joins[userId];
}

module.exports = { VANITY, findUsed, refreshInvites, startInvites, noteInviteCreated, noteInviteDeleted, trackJoin, trackLeave, rankInviters, countInvited };
