'use strict';

const { OverwriteType } = require('discord.js');
const { saveBackup, loadBackup, deleteBackup, findBackupFile } = require('../storage/depopBackups');
const { stripLegacyLockPrefix } = require('../utils/text');
const logger = require('../utils/logger');

// Rend un salon invisible pour tous les rôles (sauf ceux du bot), après avoir sauvegardé ses permissions d'origine.
// Résultats : 'ok', 'already' (déjà dépopé), 'backup-failed' ou 'failed'.
async function depopChannel(channel) {
    if (findBackupFile(channel.id)) return 'already';
    if (!saveBackup(channel)) return 'backup-failed'; // sans sauvegarde, on ne touche à rien

    // Les rôles du bot gardent l'accès au salon : sans cela, le bot ne verrait plus le salon et ne pourrait
    // plus le restaurer avec !repop. Tous les autres rôles (@everyone compris) perdent la vue.
    const botRoles = channel.guild.members.me?.roles.cache;
    const roleOverwrites = channel.guild.roles.cache.map((role) => {
        const existing = channel.permissionOverwrites.cache.get(role.id);
        if (role.id !== channel.guild.id && botRoles?.has(role.id)) {
            return {
                id: role.id,
                type: OverwriteType.Role,
                allow: existing ? existing.allow.add('ViewChannel') : ['ViewChannel'],
                deny: existing ? existing.deny.remove('ViewChannel') : [],
            };
        }
        return {
            id: role.id,
            type: OverwriteType.Role,
            allow: existing ? existing.allow.remove('ViewChannel') : [],
            deny: existing ? existing.deny.add('ViewChannel') : ['ViewChannel'],
        };
    });
    const memberOverwrites = channel.permissionOverwrites.cache
        .filter((overwrite) => overwrite.type === OverwriteType.Member)
        .map((overwrite) => ({ id: overwrite.id, type: OverwriteType.Member, allow: overwrite.allow, deny: overwrite.deny }));

    try {
        await channel.permissionOverwrites.set([...roleOverwrites, ...memberOverwrites]);
        return 'ok';
    } catch (error) {
        logger.warn('depop', `Application des permissions impossible sur ${channel.name}`, error);
        deleteBackup(channel.id);
        return 'failed';
    }
}

// Restaure les permissions d'origine d'un salon dépopé. La sauvegarde n'est supprimée
// qu'une fois la restauration réussie. Résultats : 'ok', 'no-backup' ou 'failed'.
async function repopChannel(channel) {
    const backup = loadBackup(channel.id);
    if (!backup) return 'no-backup';

    try {
        await channel.permissionOverwrites.set(backup.overwrites);
    } catch (error) {
        logger.warn('depop', `Restauration impossible sur ${channel.name}`, error);
        return 'failed';
    }
    deleteBackup(channel.id);

    // Nettoyage des salons renommés par d'anciennes versions du bot.
    const cleaned = stripLegacyLockPrefix(channel.name);
    if (cleaned !== channel.name) await channel.setName(cleaned).catch(() => {});
    return 'ok';
}

module.exports = { depopChannel, repopChannel };
