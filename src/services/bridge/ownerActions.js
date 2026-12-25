'use strict';

// Actions du PROPRIÉTAIRE DU BOT demandées depuis l'onglet Bot du tableau de bord. Elles portent sur le BOT lui-même
// (sa présence sur un serveur, qui a le droit de l'utiliser), jamais sur le contenu ou les réglages des serveurs des autres.
// Le site n'est qu'une boîte aux lettres : le bot revérifie lui-même que la demande vient bien de son propriétaire.

const { OWNER_ID } = require('../../config');
const logger = require('../../utils/logger');
const blacklist = require('../blacklist');
const { getGuildConfig, saveGuildConfig } = require('../../storage/guildConfig');
const { legalUrl } = require('../../utils/legalLinks');

const SNOWFLAKE = /^\d{17,20}$/;

function parseValue(value) {
    try {
        const parsed = JSON.parse(value || '{}');
        return { reason: String(parsed.reason || '').slice(0, 100), blacklist: parsed.blacklist === true, pro: parsed.pro === true };
    } catch {
        return { reason: '', blacklist: false, pro: false };
    }
}

// Le bot prévient le propriétaire du serveur qu'il part, et pourquoi : rien de caché.
async function notifyGuildOwner(guild, reason, blacklisted) {
    const owner = await guild.fetchOwner().catch(() => null);
    const lines = [`Le propriétaire du bot a retiré **${guild.client.user.username}** du serveur **${guild.name}**.`];
    lines.push(`**Raison :** ${reason || 'non précisée'}`);
    if (blacklisted) lines.push('Le bot ne pourra pas être ajouté de nouveau sur ce serveur.');
    lines.push('Les données du serveur seront supprimées dans 30 jours.');
    lines.push(legalUrl('contact') ? `Pour contester cette décision : <${legalUrl('contact')}>` : 'Pour contester cette décision, contacte le propriétaire du bot.');
    await owner?.send(lines.join('\n')).catch(() => {});
}

async function applyOwnerAction(client, action) {
    const { userId, field, guildId: target, value } = action;
    if (!OWNER_ID || userId !== OWNER_ID) return { ok: false, message: 'Réservé au propriétaire du bot' };
    if (!SNOWFLAKE.test(String(target))) return { ok: false, message: 'Identifiant invalide' };
    const { reason, blacklist: alsoBlacklist, pro } = parseValue(value);

    if (field === 'owner_leave') {
        const guild = client.guilds.cache.get(target);
        if (!guild) return { ok: false, message: 'Le bot n\'est plus sur ce serveur' };
        const name = guild.name;
        if (alsoBlacklist) {
            const problem = blacklist.addGuild(guild.id, { name, reason });
            if (problem) return { ok: false, message: problem };
        }
        await notifyGuildOwner(guild, reason, alsoBlacklist);
        await guild.leave();
        logger.info('owner', `Le bot a quitté "${name}" (${target}) sur demande de son propriétaire${alsoBlacklist ? ', serveur blacklisté' : ''}${reason ? ` : ${reason}` : ''}`);
        return { ok: true, message: `Le bot a quitté ${name}${alsoBlacklist ? ' (blacklisté)' : ''}` };
    }

    // Version Pro : seul le propriétaire du bot peut l'activer ou la retirer, sur le serveur de son choix (où le bot est présent).
    if (field === 'owner_pro') {
        const guild = client.guilds.cache.get(target);
        if (!guild) return { ok: false, message: 'Le bot n\'est pas sur ce serveur' };
        const config = getGuildConfig(guild.id);
        config.isPro = pro;
        saveGuildConfig(guild.id);
        logger.info('owner', `Version Pro ${pro ? 'activée' : 'retirée'} sur "${guild.name}" (${guild.id})`);
        return { ok: true, message: `Version Pro ${pro ? 'activée' : 'retirée'} sur ${guild.name}` };
    }

    if (field === 'owner_bl_add') {
        const problem = blacklist.addUser(target, { reason });
        if (problem) return { ok: false, message: problem };
        logger.info('owner', `Membre ${target} blacklisté${reason ? ` : ${reason}` : ''}`);
        return { ok: true, message: 'Membre blacklisté : il ne peut plus utiliser le bot' };
    }

    if (field === 'owner_bl_remove') {
        const removed = blacklist.removeUser(target);
        if (removed) logger.info('owner', `Membre ${target} retiré de la blacklist`);
        return { ok: removed, message: removed ? 'Membre retiré de la blacklist' : 'Ce membre n\'est pas blacklisté' };
    }

    if (field === 'owner_gbl_remove') {
        const removed = blacklist.removeGuild(target);
        if (removed) logger.info('owner', `Serveur ${target} retiré de la blacklist`);
        return { ok: removed, message: removed ? 'Serveur retiré de la blacklist' : 'Ce serveur n\'est pas blacklisté' };
    }

    return { ok: false, message: 'Action inconnue' };
}

module.exports = { applyOwnerAction };
