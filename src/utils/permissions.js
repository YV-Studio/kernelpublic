'use strict';

const { OWNER_ID } = require('../config');
const { replyEphemeral, EPHEMERAL } = require('./replies');
const { buildProRequiredEmbed } = require('./embeds');
const { getGuildConfig } = require('../storage/guildConfig');

const DENIAL_MESSAGES = {
    Administrator: 'Admin requis.',
    ManageMessages: 'Permission `Gérer les messages` requise.',
    ManageChannels: 'Permission `Gérer les salons` requise.',
    ManageRoles: 'Permission `Gérer les rôles` requise.',
    BanMembers: 'Permission `Bannir des membres` requise.',
    KickMembers: 'Permission `Expulser des membres` requise.',
    ModerateMembers: 'Permission `Modérer les membres` requise.',
    MuteMembers: 'Permission `Rendre muet` requise.',
    MoveMembers: 'Permission `Déplacer des membres` requise.',
};

// Le propriétaire du bot n'a aucun passe-droit sur les serveurs : cette fonction ne sert qu'aux
// commandes et pages propres au bot (!setpro, !viewserv, onglet "Bot" du tableau de bord).
function isBotOwner(userId) {
    return Boolean(OWNER_ID) && userId === OWNER_ID;
}

function memberHas(member, permission) {
    return member?.permissions?.has(permission) === true;
}

// Vrai si le membre possède un rôle que le propriétaire du serveur a autorisé avec !permall.
function hasCommandRole(member, guildId) {
    if (!member?.roles?.cache) return false;
    return getGuildConfig(guildId).commandRoleIds.some((roleId) => member.roles.cache.has(roleId));
}

// Membre de confiance : administrateur ou rôle !permall (exempté du filtrage automatique et de la limite de débit).
function isTrusted(member, guildId) {
    return memberHas(member, 'Administrator') || hasCommandRole(member, guildId);
}

// Un rôle !permall passe toutes les vérifications de permission du bot. La hiérarchie des rôles
// (actorOutranks, actorCanAssignRole) reste appliquée, et Discord applique ses propres règles au bot.
function hasPermission(interaction, permission) {
    return memberHas(interaction.member, permission) || hasCommandRole(interaction.member, interaction.guild.id);
}

// Renvoie true (après avoir répondu) si l'utilisateur n'a pas la permission demandée.
async function denyUnlessPermitted(interaction, permission, message) {
    if (hasPermission(interaction, permission)) return false;
    await replyEphemeral(interaction, message || DENIAL_MESSAGES[permission] || 'Permission insuffisante.');
    return true;
}

async function denyUnlessBotOwner(interaction) {
    if (isBotOwner(interaction.user.id)) return false;
    await replyEphemeral(interaction, 'Commande réservée au propriétaire du bot.');
    return true;
}

// Propriétaire du serveur, ou rôle qu'il a autorisé avec !permall.
async function denyUnlessGuildOwner(interaction) {
    if (interaction.user.id === interaction.guild.ownerId || hasCommandRole(interaction.member, interaction.guild.id)) return false;
    await replyEphemeral(interaction, 'Commande réservée au propriétaire du serveur.');
    return true;
}

// Propriétaire du serveur uniquement : ni le propriétaire du bot, ni un rôle !permall, ni un administrateur.
async function denyUnlessStrictGuildOwner(interaction) {
    if (interaction.user.id === interaction.guild.ownerId) return false;
    await replyEphemeral(interaction, 'Seul le propriétaire du serveur peut utiliser cette commande.');
    return true;
}

// Renvoie true (après avoir répondu) si le serveur n'a pas accès aux fonctionnalités Pro.
async function denyUnlessPro(interaction, config) {
    if (config.isPro) return false;
    await interaction.reply({ embeds: [buildProRequiredEmbed()], flags: EPHEMERAL });
    return true;
}

// Vérifie que le modérateur est strictement au-dessus de la cible dans la hiérarchie des rôles.
function actorOutranks(interaction, target) {
    if (interaction.user.id === interaction.guild.ownerId) return true;
    if (target.id === interaction.guild.ownerId) return false;
    return interaction.member.roles.highest.position > target.roles.highest.position;
}

// Vérifie que le bot est strictement au-dessus de la cible dans la hiérarchie des rôles.
function botOutranks(guild, target) {
    if (target.id === guild.ownerId) return false;
    return guild.members.me.roles.highest.position > target.roles.highest.position;
}

// Vérifie qu'un modérateur peut attribuer un rôle donné (hiérarchie + rôle non géré par une intégration).
function actorCanAssignRole(interaction, role) {
    if (role.managed || role.id === interaction.guild.id) return false;
    if (interaction.user.id === interaction.guild.ownerId) return true;
    return role.position < interaction.member.roles.highest.position;
}

module.exports = {
    isBotOwner, memberHas, hasCommandRole, isTrusted, hasPermission, denyUnlessPermitted, denyUnlessBotOwner,
    denyUnlessGuildOwner, denyUnlessStrictGuildOwner, denyUnlessPro, actorOutranks, botOutranks, actorCanAssignRole,
};
