'use strict';

// « Sans le rôle, aucun accès » : met le serveur en ordre pour la vérification.
//
// Ce que fait l'installation (4 changements, tous annulables avec `k!desinstaller`) :
//   1. le rôle de vérification reçoit la permission « Voir les salons » ;
//   2. le bot reçoit ce rôle (pour continuer à tout voir) ;
//   3. dans le salon de vérification : @everyone peut lire sans écrire, le bot garde ses droits, le rôle vérifié ne le voit plus ;
//   4. @everyone perd « Voir les salons » : tous les salons deviennent invisibles sans le rôle.
// Les salons qui accordent EXPLICITEMENT la vue à @everyone restent visibles de tous (à toi de vérifier ceux-là).
// Les membres déjà présents n'ont PAS le rôle : `k!membres` le leur donne.

const { EmbedBuilder, PermissionFlagsBits: P, PermissionsBitField } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { saveGuildConfig } = require('../storage/guildConfig');
const { sendLog } = require('./modLog');
const logger = require('../utils/logger');
const { describeError } = require('../utils/errorCodes');

const CONFIRM_PREFIX = 'verif_setup:';
const READ_ONLY = { ViewChannel: true, ReadMessageHistory: true, SendMessages: false, AddReactions: false, CreatePublicThreads: false, CreatePrivateThreads: false, SendMessagesInThreads: false };
const BOT_ACCESS = { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, EmbedLinks: true, AttachFiles: true, ManageMessages: true };
// Copies : selon l'état de l'objet, add() et remove() de discord.js peuvent modifier l'original. On ne touche jamais aux permissions
// d'un rôle autrement qu'en envoyant un nouvel ensemble à Discord, et on garde une copie intacte pour le retour en arrière.
const copyOf = (permissions) => new PermissionsBitField(permissions.bitfield);
const withBit = (permissions, bit) => copyOf(permissions).add(bit);
const withoutBit = (permissions, bit) => copyOf(permissions).remove(bit);

const givingRole = new Set(); // serveurs où un envoi de rôle est en cours

const confirmId = (kind, channelId) => `${CONFIRM_PREFIX}${kind}:${channelId}`;

function roleOf(guild, config) {
    return config.verification.roleId ? guild.roles.cache.get(config.verification.roleId) : null;
}

// Membres humains et bots sans le rôle (d'après le cache : le bot charge la liste complète avant d'agir).
const withoutRole = (guild, role) => [...guild.members.cache.values()].filter((member) => !member.roles.cache.has(role.id));

// Problèmes qui empêchent l'installation (liste vide = prêt).
function installProblems(guild, config, channel) {
    const v = config.verification;
    const me = guild.members.me;
    const problems = [];
    if (!config.isPro) problems.push('La vérification est un avantage Pro.');
    const role = roleOf(guild, config);
    if (!v.enabled || !role) problems.push('Active d\'abord la vérification avec un rôle : `k!verification config @Rôle mode:captcha`.');
    else if (!role.editable) problems.push(`Mon rôle doit être placé AU-DESSUS de « ${role.name} ».`);
    if (!channel?.isTextBased?.() || channel.isThread?.() || channel.isVoiceBased?.()) problems.push('Choisis un salon textuel pour la vérification.');
    const lacking = [P.ManageRoles, P.ManageChannels].filter((bit) => !me.permissions.has(bit));
    if (lacking.length) problems.push('Il me manque « Gérer les rôles » et/ou « Gérer les salons ».');
    return problems;
}

// Texte de confirmation : dit précisément ce qui va changer.
function installSummary(guild, config, channel) {
    const role = roleOf(guild, config);
    const lacking = role ? withoutRole(guild, role).filter((member) => !member.user.bot).length : 0;
    return [
        `**Installation de la vérification dans ${channel}**`,
        `1. ${role} reçoit « Voir les salons » (et moi aussi, par ce rôle).`,
        `2. Dans ${channel} : tout le monde peut lire sans écrire ; ${role} ne le voit plus.`,
        '3. **@everyone perd « Voir les salons » : sans le rôle, plus aucun salon n\'est visible.**',
        '',
        lacking
            ? `**${lacking} membre(s) n'ont pas encore le rôle et perdraient l'accès.** Donne-le-leur d'abord avec \`k!membres\` (conseillé).`
            : 'Tous les membres actuels ont déjà le rôle.',
        'Annulable à tout moment : `k!desinstaller`.',
    ].join('\n');
}

// Applique l'installation. Retourne le texte à afficher. En cas d'échec, tout ce qui a été fait est défait.
async function runInstall(guild, config, channelId, userId) {
    const v = config.verification;
    const channel = guild.channels.cache.get(channelId);
    const problems = installProblems(guild, config, channel);
    if (problems.length) return problems.join('\n');

    const role = roleOf(guild, config);
    const everyone = guild.roles.everyone;
    const me = guild.members.me;
    const hadView = everyone.permissions.has(P.ViewChannel);
    const undo = [];
    try {
        if (!me.roles.cache.has(role.id)) {
            await me.roles.add(role, 'Vérification : le bot garde l\'accès à tout');
            undo.push(() => me.roles.remove(role));
        }
        if (!role.permissions.has(P.ViewChannel)) {
            const before = copyOf(role.permissions);
            await role.setPermissions(withBit(role.permissions, P.ViewChannel), 'Vérification : le rôle voit les salons');
            undo.push(() => role.setPermissions(before));
        }
        await channel.permissionOverwrites.edit(me.id, BOT_ACCESS, { reason: 'Vérification : le bot garde l\'accès au salon' });
        undo.push(() => channel.permissionOverwrites.delete(me.id));
        await channel.permissionOverwrites.edit(everyone, READ_ONLY, { reason: 'Vérification : lecture seule pour tous' });
        undo.push(() => channel.permissionOverwrites.delete(everyone));
        await channel.permissionOverwrites.edit(role, { ViewChannel: false }, { reason: 'Vérification : les membres vérifiés quittent ce salon' });
        undo.push(() => channel.permissionOverwrites.delete(role));
        if (hadView) await everyone.setPermissions(withoutBit(everyone.permissions, P.ViewChannel), 'Vérification : sans le rôle, aucun accès');
    } catch (error) {
        logger.warn('verification', `Installation impossible sur ${guild.id}, retour en arrière`, error);
        for (const step of undo.reverse()) await Promise.resolve().then(step).catch(() => {});
        return `${describeError(error)} L'installation a échoué et tout a été remis comme avant. Vérifie mes permissions (« Gérer les rôles », « Gérer les salons ») et la position de mon rôle.`;
    }

    v.install = { everyoneHadView: hadView, channelId: channel.id, at: Date.now() };
    saveGuildConfig(guild.id);
    await sendLog(guild, new EmbedBuilder().setTitle('Vérification installée')
        .setDescription(`Par <@${userId}> dans ${channel} : sans le rôle ${role}, plus aucun accès aux salons.`).setColor(COLORS.warning).setTimestamp()).catch(() => {});
    return `Installé. Sans ${role}, un membre ne voit plus que ${channel}. Publie le bouton avec \`k!verification panneau\` si ce n'est pas déjà fait.\n`
        + 'Vérifie les salons qui donnent EXPLICITEMENT la vue à @everyone : ils restent visibles de tous.';
}

// Annule l'installation : @everyone revoit les salons, le salon de vérification retrouve ses permissions d'avant.
async function runUninstall(guild, config) {
    const v = config.verification;
    const install = v.install;
    if (!install) return 'Rien à annuler : l\'installation n\'a pas été faite avec Kernel.';
    const everyone = guild.roles.everyone;
    const role = roleOf(guild, config);
    const failures = [];
    if (install.everyoneHadView && !everyone.permissions.has(P.ViewChannel)) {
        await everyone.setPermissions(withBit(everyone.permissions, P.ViewChannel), 'Vérification désinstallée').catch(() => failures.push('« Voir les salons » pour @everyone'));
    }
    const channel = guild.channels.cache.get(install.channelId);
    if (channel) {
        for (const target of [everyone, role, guild.members.me].filter(Boolean)) {
            await channel.permissionOverwrites.delete(target.id, 'Vérification désinstallée').catch(() => failures.push(`permissions du salon pour ${target.name || 'le bot'}`));
        }
    }
    if (failures.length) return `Désinstallation incomplète : je n'ai pas pu rétablir ${failures.join(', ')}. Corrige-le à la main.`;
    v.install = null;
    saveGuildConfig(guild.id);
    return 'Désinstallé : @everyone revoit les salons, le salon de vérification retrouve ses permissions. La vérification reste configurée (`k!verification desactiver` pour l\'arrêter).';
}

// Donne le rôle à tous les membres actuels (bots compris : sans lui ils perdraient l'accès). Long : se fait en arrière-plan.
async function runGiveRole(guild, config, notifyChannel) {
    const role = roleOf(guild, config);
    if (!config.isPro || !role || !role.editable) return 'Impossible : la vérification doit être active avec un rôle placé sous le mien.';
    if (givingRole.has(guild.id)) return 'Un envoi du rôle est déjà en cours sur ce serveur.';
    await guild.members.fetch().catch(() => {});
    const targets = withoutRole(guild, role);
    if (!targets.length) return 'Tous les membres ont déjà le rôle.';

    givingRole.add(guild.id);
    (async () => {
        let added = 0;
        let failed = 0;
        for (const member of targets) {
            const done = await member.roles.add(role, 'Vérification : rôle donné aux membres actuels').then(() => true, () => false);
            if (done) added++; else failed++;
        }
        givingRole.delete(guild.id);
        const report = `Rôle ${role} : ${added} membre(s) servis${failed ? `, ${failed} échec(s) (rôle trop haut ou membre parti)` : ''}.`;
        await notifyChannel?.send?.({ content: report, allowedMentions: { parse: [] } }).catch(() => {});
    })().catch((error) => { givingRole.delete(guild.id); logger.warn('verification', 'Envoi du rôle interrompu', error); });
    return `Je donne ${role} à **${targets.length}** membre(s) en arrière-plan (environ ${Math.max(1, Math.ceil(targets.length / 60))} minute(s)). Je préviens ici quand c'est fini.`;
}

module.exports = { CONFIRM_PREFIX, confirmId, installProblems, installSummary, runInstall, runUninstall, runGiveRole, withoutRole };
