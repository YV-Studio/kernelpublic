'use strict';

// Réglages des fonctions modifiables depuis le tableau de bord, décrits UNE seule fois ici.
// Le bot envoie cette description (le "schéma") au site : le site dessine les champs et vérifie la forme des valeurs,
// mais c'est toujours le bot qui revérifie tout avant d'écrire (droits, salon ou rôle existants, limites, Pro).

const { ChannelType, PermissionFlagsBits } = require('discord.js');
const { unsafeText } = require('./contentFilter');
const { canConfigure } = require('./tempVoice');
const { refreshInvites } = require('./invites');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

const SNOWFLAKE = /^\d{17,20}$/;
const MODE_VALUES = [{ value: 'bouton', label: 'Bouton (un clic)' }, { value: 'question', label: 'Question' }, { value: 'captcha', label: 'Captcha (code en image)' }];

const SECTIONS = [
    {
        id: 'vocal', title: 'Vocaux temporaires', help: 'Un membre rejoint le salon de création : un vocal à lui est créé. Les options marquées Pro ne marchent que sur un serveur Pro.',
        fields: [
            { key: 'tempVoice.lobbyId', type: 'voice', label: 'Salon de création' },
            { key: 'tempVoice.categoryId', type: 'category', label: 'Catégorie des nouveaux vocaux' },
            { key: 'tempVoice.template', type: 'text', label: 'Modèle de nom ({pseudo})', max: 60, pro: true },
            { key: 'tempVoice.defaultLimit', type: 'int', label: 'Places par défaut (0 = illimité)', min: 0, max: 99, pro: true },
            { key: 'tempVoice.creatorRoleId', type: 'role', label: 'Rôle obligatoire pour créer un vocal', pro: true },
        ],
    },
    {
        id: 'tickets', title: 'Tickets', pro: true, help: 'Salons privés entre un membre et le staff. Publie le bouton avec k!ticket panneau.',
        fields: [
            { key: 'tickets.staffRoleId', type: 'role', label: 'Rôle du staff (obligatoire)' },
            { key: 'tickets.categoryId', type: 'category', label: 'Catégorie des tickets' },
            { key: 'tickets.logChannelId', type: 'text-channel', label: 'Salon de transcription' },
            { key: 'tickets.maxPerUser', type: 'int', label: 'Tickets ouverts par membre', min: 1, max: 5 },
        ],
    },
    {
        id: 'verification', title: 'Vérification des nouveaux membres', pro: true,
        help: 'Le rôle de vérification doit être sous le rôle du bot. Mode captcha : un code en image à recopier. Mode question : la réponse se définit avec k!verification question. « Sans le rôle, aucun accès » : k!verification installer. Publie le bouton avec k!verification panneau.',
        fields: [
            { key: 'verification.enabled', type: 'bool', label: 'Vérification activée' },
            { key: 'verification.roleId', type: 'role', label: 'Rôle donné une fois vérifié' },
            { key: 'verification.mode', type: 'enum', label: 'Mode', values: MODE_VALUES },
            { key: 'verification.question', type: 'text', label: 'Question (mode question)', max: 45 },
            { key: 'verification.minAccountDays', type: 'int', label: 'Âge minimum du compte (jours, 0 = aucun)', min: 0, max: 365 },
            { key: 'verification.kickAfterHours', type: 'int', label: 'Expulser les non vérifiés après (heures, 0 = jamais)', min: 0, max: 720 },
        ],
    },
    {
        id: 'niveaux', title: 'Niveaux (suite)', pro: true,
        fields: [{ key: 'levelVoiceXp', type: 'bool', label: 'XP en vocal' }],
    },
    {
        id: 'invitations', title: 'Suivi des invitations', help: 'Le bot note qui a invité chaque nouveau membre. Classement : k!invitations classement. Kernel a besoin de « Gérer le serveur » pour lire les invitations.',
        fields: [
            { key: 'invites.enabled', type: 'bool', label: 'Suivi activé' },
            { key: 'invites.channelId', type: 'text-channel', label: 'Salon où annoncer les arrivées (facultatif)' },
        ],
    },
    {
        id: 'starboard', title: 'Starboard', pro: true, help: 'Un message qui reçoit assez d\'étoiles est repris dans le salon choisi.',
        fields: [
            { key: 'starboard.enabled', type: 'bool', label: 'Starboard activé' },
            { key: 'starboard.channelId', type: 'text-channel', label: 'Salon du starboard' },
            { key: 'starboard.threshold', type: 'int', label: 'Étoiles nécessaires', min: 1, max: 20 },
        ],
    },
    {
        id: 'journal', title: 'Journal avancé', pro: true, help: 'Messages modifiés ou supprimés, entrées et sorties de vocal, changements de rôles.',
        fields: [
            { key: 'journal.channelId', type: 'text-channel', label: 'Salon du journal' },
            { key: 'journal.messages', type: 'bool', label: 'Messages modifiés et supprimés' },
            { key: 'journal.voice', type: 'bool', label: 'Entrées et sorties de vocal' },
            { key: 'journal.roles', type: 'bool', label: 'Changements de rôles' },
        ],
    },
    {
        id: 'abus', title: 'Anti-abus', pro: true, help: 'Supprime les messages abusifs (sauf pour ceux qui gèrent les messages).',
        fields: [
            { key: 'abuse.mentions.enabled', type: 'bool', label: 'Limiter les mentions' },
            { key: 'abuse.mentions.max', type: 'int', label: 'Mentions maximum par message', min: 2, max: 50 },
            { key: 'abuse.caps.enabled', type: 'bool', label: 'Limiter les majuscules' },
            { key: 'abuse.caps.percent', type: 'int', label: 'Pourcentage de majuscules maximum', min: 50, max: 100 },
            { key: 'abuse.emojis.enabled', type: 'bool', label: 'Limiter les emojis' },
            { key: 'abuse.emojis.max', type: 'int', label: 'Emojis maximum par message', min: 3, max: 50 },
            { key: 'abuse.ghostPing', type: 'bool', label: 'Signaler les mentions fantômes' },
        ],
    },
];

const SPECS = new Map();
for (const section of SECTIONS) {
    for (const field of section.fields) SPECS.set(field.key, { ...field, section: section.id, pro: Boolean(field.pro || section.pro) });
}

const findSpec = (key) => (typeof key === 'string' ? SPECS.get(key) : undefined);

function readPath(config, key) {
    return key.split('.').reduce((node, part) => (node === undefined || node === null ? undefined : node[part]), config);
}
function writePath(config, key, value) {
    const parts = key.split('.');
    const last = parts.pop();
    const node = parts.reduce((current, part) => current[part], config);
    node[last] = value;
}

// Version envoyée au site : pas de fonctions, seulement des données.
function publicSchema() {
    return SECTIONS.map((section) => ({
        id: section.id, title: section.title, help: section.help || '', pro: Boolean(section.pro),
        fields: section.fields.map((field) => ({
            key: field.key, type: field.type, label: field.label, pro: Boolean(field.pro || section.pro),
            ...(field.min !== undefined ? { min: field.min, max: field.max } : {}),
            ...(field.type === 'text' ? { max: field.max } : {}),
            ...(field.values ? { values: field.values } : {}),
        })),
    }));
}

function currentValues(config) {
    const values = {};
    for (const key of SPECS.keys()) values[key] = readPath(config, key) ?? null;
    return values;
}

const isEmpty = (raw) => raw === null || raw === undefined || raw === '';

// Valide une valeur brute (texte venant du site, valeur venant d'une commande). Retourne { ok: true, value } ou { ok: false, message }.
function coerce(spec, raw, guild) {
    const bad = (message) => ({ ok: false, message });
    switch (spec.type) {
        case 'bool':
            if (raw === true || raw === '1' || raw === 1) return { ok: true, value: true };
            if (raw === false || raw === '0' || raw === 0) return { ok: true, value: false };
            return bad('Valeur invalide');
        case 'int': {
            const number = typeof raw === 'number' ? raw : Number(raw);
            if (isEmpty(raw) || !Number.isInteger(number) || number < spec.min || number > spec.max) return bad(`Nombre entier entre ${spec.min} et ${spec.max} attendu`);
            return { ok: true, value: number };
        }
        case 'enum': {
            const allowed = spec.values.map((entry) => entry.value);
            return allowed.includes(raw) ? { ok: true, value: raw } : bad('Choix invalide');
        }
        case 'text': {
            if (isEmpty(raw)) return { ok: true, value: null };
            if (typeof raw !== 'string') return bad('Texte attendu');
            const text = raw.trim();
            if (text.length > spec.max) return bad(`Texte trop long (${spec.max} caractères au maximum)`);
            return { ok: true, value: text || null };
        }
        case 'text-channel': case 'voice': case 'category': case 'role': {
            if (isEmpty(raw)) return { ok: true, value: null };
            if (typeof raw !== 'string' || !SNOWFLAKE.test(raw)) return bad('Identifiant invalide');
            if (spec.type === 'role') {
                const role = guild.roles.cache.get(raw);
                return role && !role.managed && role.id !== guild.id ? { ok: true, value: raw } : bad('Rôle introuvable sur ce serveur');
            }
            const channel = guild.channels.cache.get(raw);
            if (spec.type === 'category') return channel?.type === ChannelType.GuildCategory ? { ok: true, value: raw } : bad('Catégorie introuvable');
            if (spec.type === 'voice') return channel?.type === ChannelType.GuildVoice ? { ok: true, value: raw } : bad('Salon vocal introuvable');
            return channel?.isTextBased?.() && !channel.isThread?.() && !channel.isVoiceBased?.() ? { ok: true, value: raw } : bad('Salon textuel introuvable');
        }
        default:
            return bad('Réglage inconnu');
    }
}

// Règles qui dépendent d'autres réglages. Retourne un texte d'erreur ou null.
function crossCheck(spec, value, guild, config) {
    switch (spec.key) {
        case 'verification.roleId': {
            const role = value ? guild.roles.cache.get(value) : null;
            return role && !role.editable ? 'Mon rôle doit être placé AU-DESSUS de ce rôle pour que je puisse le donner.' : null;
        }
        case 'verification.enabled': {
            if (!value) return null;
            const v = config.verification;
            if (!v.roleId || !guild.roles.cache.has(v.roleId)) return 'Choisis d\'abord le rôle donné une fois vérifié.';
            if (v.mode === 'question' && !(v.question && v.answer)) return 'Mode question : définis la question et la réponse avec k!verification question.';
            return null;
        }
        case 'invites.enabled':
            return value && !guild.members.me?.permissions.has(PermissionFlagsBits.ManageGuild) ? 'Donne d\'abord à Kernel la permission « Gérer le serveur » : elle sert à lire les invitations.' : null;
        case 'verification.mode':
            return null;
        case 'tempVoice.lobbyId': case 'tempVoice.categoryId': {
            const next = { ...config.tempVoice, [spec.key.split('.')[1]]: value };
            if (!next.lobbyId) return null;
            const lobby = guild.channels.cache.get(next.lobbyId);
            if (!lobby || lobby.id === guild.afkChannelId || config.tempVoice.rooms[lobby.id]) return 'Choisis un vocal permanent, différent du salon AFK.';
            const category = next.categoryId ? guild.channels.cache.get(next.categoryId) : lobby.parent;
            return canConfigure(lobby, category) ? null : 'Kernel a besoin de voir le salon, de déplacer les membres et de gérer les salons dans la catégorie de destination (voir k!diagnostic).';
        }
        case 'tempVoice.template':
            return value && !String(value).includes('{pseudo}') ? 'Le modèle doit contenir {pseudo}.' : (value ? unsafeText(config, value.replace('{pseudo}', '')) : null);
        case 'tickets.staffRoleId':
            return null;
        default:
            return null;
    }
}

// Applique un réglage. Retourne { ok, message, shown }.
function applySetting(guild, key, raw) {
    const spec = findSpec(key);
    if (!spec) return { ok: false, message: 'Réglage inconnu' };
    const config = getGuildConfig(guild.id);
    if (spec.pro && !config.isPro) return { ok: false, message: 'Avantage Pro : ce serveur n\'est pas Pro' };

    const checked = coerce(spec, raw, guild);
    if (!checked.ok) return checked;
    const problem = crossCheck(spec, checked.value, guild, config);
    if (problem) return { ok: false, message: problem };

    writePath(config, key, checked.value);
    if (key === 'verification.enabled' && checked.value) config.verification.enabledAt = Date.now();
    if (key === 'invites.enabled') refreshInvites(guild);
    saveGuildConfig(guild.id);

    const shown = spec.type === 'bool' ? (checked.value ? 'activé' : 'désactivé')
        : checked.value === null ? 'vide'
            : spec.type === 'role' ? `<@&${checked.value}>` : ['text-channel', 'voice', 'category'].includes(spec.type) ? `<#${checked.value}>` : String(checked.value);
    return { ok: true, message: 'Appliqué', shown, spec };
}

module.exports = { SECTIONS, findSpec, publicSchema, currentValues, applySetting, coerce, readPath };
