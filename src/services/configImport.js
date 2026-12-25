'use strict';

// Export et import des RÉGLAGES d'un serveur (k!config). Seule une liste fermée de réglages est acceptée, chacun contrôlé :
//  - un salon ou un rôle doit exister SUR CE SERVEUR (un fichier venant d'un autre serveur n'y met pas d'identifiants morts) ;
//  - textes, nombres, couleurs, mots interdits, paliers : formes et limites vérifiées (rien qui fasse planter un embed) ;
//  - jamais importés : les rôles qui donnent accès à toutes les commandes (réservé au propriétaire du serveur), le statut Pro,
//    l'historique (cas, avertissements, journal d'audit), les données des membres, l'état du verrouillage anti-raid.

const { validatePrefix } = require('../prefix/prefixes');
const { checkBannedWord, normalize } = require('./textMatch');
const { checkStep } = require('./escalation');
const { ChannelType } = require('discord.js');

const SNOWFLAKE = /^\d{17,20}$/;
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const ok = (value, dropped = 0) => ({ ok: true, value, dropped });
const no = (reason) => ({ ok: false, reason });

const isTextChannel = (channel) => Boolean(channel?.isTextBased?.() && !channel.isThread?.() && !channel.isVoiceBased?.());
const usableRole = (guild, id) => { const role = guild.roles.cache.get(id); return Boolean(role && !role.managed && role.id !== guild.id); };

// ----- Contrôles réutilisables : chacun renvoie ok(valeur) ou no(raison) -----

const textChannelOrNull = (value, { guild }) => {
    if (value === null) return ok(null);
    if (typeof value !== 'string' || !SNOWFLAKE.test(value)) return no('identifiant invalide');
    return isTextChannel(guild.channels.cache.get(value)) ? ok(value) : no('salon textuel introuvable sur ce serveur');
};
const channelTypeOrNull = (type) => (value, { guild }) => {
    if (value === null) return ok(null);
    if (typeof value !== 'string' || !SNOWFLAKE.test(value)) return no('identifiant invalide');
    return guild.channels.cache.get(value)?.type === type ? ok(value) : no('salon introuvable sur ce serveur');
};
const anyChannelOrNull = (value, { guild }) => {
    if (value === null) return ok(null);
    if (typeof value !== 'string' || !SNOWFLAKE.test(value)) return no('identifiant invalide');
    return guild.channels.cache.has(value) ? ok(value) : no('salon introuvable sur ce serveur');
};
const roleOrNull = (value, { guild }) => {
    if (value === null) return ok(null);
    if (typeof value !== 'string' || !SNOWFLAKE.test(value)) return no('identifiant invalide');
    return usableRole(guild, value) ? ok(value) : no('rôle introuvable sur ce serveur');
};
const textOrNull = (max) => (value) => {
    if (value === null) return ok(null);
    if (typeof value !== 'string') return no('texte attendu');
    return value.length <= max ? ok(value) : no(`texte trop long (${max} caractères au maximum)`);
};
const patternOrNull = (pattern, hint) => (value) => {
    if (value === null) return ok(null);
    return typeof value === 'string' && pattern.test(value) ? ok(value) : no(hint);
};
const integer = (min, max) => (value) => (Number.isInteger(value) && value >= min && value <= max ? ok(value) : no(`nombre entier entre ${min} et ${max} attendu`));
const boolean = (value) => (typeof value === 'boolean' ? ok(value) : no('vrai ou faux attendu'));
const pingValue = (value, { guild }) => {
    if (value === 'none' || value === 'everyone' || value === 'here') return ok(value);
    return typeof value === 'string' && SNOWFLAKE.test(value) && usableRole(guild, value) ? ok(value) : no('mention invalide (none, everyone, here ou un rôle de ce serveur)');
};

// Liste : les entrées valides sont gardées, les autres comptées comme écartées.
const list = (max, checkOne) => (value, context) => {
    if (!Array.isArray(value)) return no('liste attendue');
    const kept = [];
    let dropped = 0;
    for (const entry of value) {
        const result = kept.length < max ? checkOne(entry, context, kept) : no('trop d\'entrées');
        if (result.ok) kept.push(result.value);
        else dropped++;
    }
    return ok(kept, dropped);
};
const idInGuild = (kind) => (entry, { guild }) => {
    if (typeof entry !== 'string' || !SNOWFLAKE.test(entry)) return no('identifiant invalide');
    const found = kind === 'role' ? usableRole(guild, entry) : guild.channels.cache.has(entry);
    return found ? ok(entry) : no('introuvable');
};
const uniqueId = (check) => (entry, context, kept) => { const result = check(entry, context); return result.ok && kept.includes(result.value) ? no('doublon') : result; };
const wordEntry = (entry, _context, kept) => {
    if (typeof entry !== 'string' || checkBannedWord(entry)) return no('mot invalide');
    const word = normalize(entry).trim();
    return kept.includes(word) ? no('doublon') : ok(word);
};

const shapedObject = (shape) => (value, context) => {
    if (!isPlain(value)) return no('objet attendu');
    const result = {};
    for (const [key, check] of Object.entries(shape)) {
        if (!hasOwn(value, key)) continue;
        const checked = check(value[key], context);
        if (!checked.ok) return no(`${key} : ${checked.reason}`);
        result[key] = checked.value;
    }
    return ok(result);
};

const levelRoles = (value, context) => {
    if (!isPlain(value)) return no('objet attendu');
    const result = {};
    let dropped = 0;
    for (const [level, roleId] of Object.entries(value)) {
        const levelOk = /^\d{1,4}$/.test(level) && Number(level) >= 1 && Number(level) <= 1000;
        if (levelOk && typeof roleId === 'string' && SNOWFLAKE.test(roleId) && usableRole(context.guild, roleId) && Object.keys(result).length < 50) result[level] = roleId;
        else dropped++;
    }
    return ok(result, dropped);
};

const escalation = (value) => {
    if (!Array.isArray(value)) return no('liste attendue');
    const kept = [];
    let dropped = 0;
    for (const raw of value) {
        const step = isPlain(raw) ? { warns: raw.warns, action: raw.action, minutes: raw.action === 'mute' ? raw.minutes : undefined } : null;
        if (!step || checkStep(step, kept)) { dropped++; continue; }
        kept.push(step.action === 'mute' ? step : { warns: step.warns, action: step.action });
    }
    return ok(kept.sort((a, b) => a.warns - b.warns), dropped);
};

// Prefixe : doit passer les mêmes règles que k!prefixe.
const prefix = (value) => {
    if (value === null) return ok(null);
    if (typeof value !== 'string') return no('texte attendu');
    const problem = validatePrefix(value);
    return problem ? no('préfixe refusé') : ok(value);
};

// ----- La liste fermée des réglages importables -----

const SETTINGS = {
    // Salons
    logChannelId: textChannelOrNull, startupChannelId: textChannelOrNull, suggestionChannelId: textChannelOrNull,
    birthdayChannelId: textChannelOrNull, bugReportChannelId: textChannelOrNull, confessionChannelId: textChannelOrNull,
    welcomeChannelId: textChannelOrNull, goodbyeChannelId: textChannelOrNull, routeChannelId: textChannelOrNull,
    twitchAlertChannelId: textChannelOrNull, youtubeAlertChannelId: textChannelOrNull,
    goalChannelId: anyChannelOrNull, voiceCounterChannelId: anyChannelOrNull,
    // Rôles
    voiceCounterExcludedRoleId: roleOrNull,
    autoRoleIds: list(10, uniqueId(idInGuild('role'))),
    linkWhitelistRoles: list(50, uniqueId(idInGuild('role'))),
    levelRoles,
    // Modération
    antiSpam: boolean,
    levelsEnabled: boolean, levelMessages: boolean,
    bannedWords: list(500, wordEntry),
    autoModKeywords: (value, context) => {
        const words = list(200, (entry, ctx, kept) => wordEntry(isPlain(entry) ? entry.word : null, ctx, kept.map((item) => item.word)))(value, context);
        return words.ok ? ok(words.value.map((word) => ({ word })), words.dropped) : words;
    },
    linkWhitelist: list(100, uniqueId(idInGuild('channel'))),
    warnExpireDays: integer(0, 365),
    escalation,
    antiRaid: shapedObject({ enabled: boolean, joinThreshold: integer(2, 50), joinWindowSec: integer(3, 120), lockMinutes: integer(1, 1440) }),
    // Apparence et messages
    prefix,
    embedColor: patternOrNull(/^#[0-9a-fA-F]{6}$/, 'couleur #RRGGBB attendue'),
    welcomeMessage: textOrNull(1000), goodbyeMessage: textOrNull(1000),
    rules: shapedObject({ title: textOrNull(256), text: textOrNull(3800), confirmation: textOrNull(500), buttonLabel: textOrNull(80), roleId: roleOrNull }),
    // Fonctions Pro (1.21) : jamais d'activation, de réponse secrète ni d'état en cours via un import
    levelVoiceXp: boolean,
    levelNoXpChannels: list(50, uniqueId(idInGuild('channel'))),
    levelNoXpRoles: list(50, uniqueId(idInGuild('role'))),
    levelMultipliers: (value, context) => {
        if (!isPlain(value)) return no('objet attendu');
        const result = {};
        let dropped = 0;
        for (const [roleId, multiplier] of Object.entries(value)) {
            if (typeof multiplier === 'number' && multiplier > 1 && multiplier <= 5 && SNOWFLAKE.test(roleId) && usableRole(context.guild, roleId) && Object.keys(result).length < 20) result[roleId] = multiplier;
            else dropped++;
        }
        return ok(result, dropped);
    },
    tickets: shapedObject({ categoryId: channelTypeOrNull(ChannelType.GuildCategory), staffRoleId: roleOrNull, logChannelId: textChannelOrNull, maxPerUser: integer(1, 5) }),
    verification: shapedObject({ roleId: roleOrNull, mode: (value) => (['bouton', 'question', 'captcha'].includes(value) ? ok(value) : no('bouton, question ou captcha attendu')), question: textOrNull(45), minAccountDays: integer(0, 365), kickAfterHours: integer(0, 720) }),
    starboard: shapedObject({ channelId: textChannelOrNull, threshold: integer(1, 20) }),
    journal: shapedObject({ channelId: textChannelOrNull, messages: boolean, voice: boolean, roles: boolean }),
    abuse: shapedObject({
        mentions: shapedObject({ enabled: boolean, max: integer(2, 50) }),
        caps: shapedObject({ enabled: boolean, percent: integer(50, 100) }),
        emojis: shapedObject({ enabled: boolean, max: integer(3, 50) }),
        ghostPing: boolean,
    }),
    tempVoice: shapedObject({ lobbyId: channelTypeOrNull(ChannelType.GuildVoice), categoryId: channelTypeOrNull(ChannelType.GuildCategory), template: textOrNull(60), defaultLimit: integer(0, 99), creatorRoleId: roleOrNull }),
    // Alertes de lives
    twitchUsername: patternOrNull(/^[A-Za-z0-9_]{3,25}$/, 'nom Twitch invalide'),
    twitchCustomTitle: textOrNull(256), twitchCustomMessage: textOrNull(1000), twitchAlertPing: pingValue,
    youtubeChannelId: patternOrNull(/^UC[\w-]{22}$/, 'identifiant de chaîne YouTube invalide (UC...)'),
    youtubeChannelName: textOrNull(100), youtubeCustomTitle: textOrNull(256), youtubeCustomMessage: textOrNull(1000), youtubeAlertPing: pingValue,
};

// Exporte les réglages (jamais l'historique ni les données de membres).
// Parties d'un objet de réglages qui sont exportées (le reste : état en cours, historique, secrets).
const EXPORT_PICK = {
    rules: ['title', 'text', 'confirmation', 'buttonLabel', 'roleId'],
    tickets: ['categoryId', 'staffRoleId', 'logChannelId', 'maxPerUser'],
    verification: ['roleId', 'mode', 'question', 'minAccountDays', 'kickAfterHours'], // jamais la réponse
    starboard: ['channelId', 'threshold'],
    journal: ['channelId', 'messages', 'voice', 'roles'],
    abuse: ['mentions', 'caps', 'emojis', 'ghostPing'],
    tempVoice: ['lobbyId', 'categoryId', 'template', 'defaultLimit', 'creatorRoleId'],
};
const MERGED = new Set(['rules', 'antiRaid', ...Object.keys(EXPORT_PICK)]);

function exportSettings(config) {
    const settings = {};
    for (const key of Object.keys(SETTINGS)) {
        if (hasOwn(EXPORT_PICK, key)) {
            settings[key] = Object.fromEntries(EXPORT_PICK[key].map((field) => [field, config[key][field]]));
        } else {
            settings[key] = config[key];
        }
    }
    return settings;
}

// Fusion en profondeur d'objets simples (les sous-objets comme abuse.mentions gardent leurs autres champs).
function deepMerge(target, patch) {
    const result = { ...target };
    for (const [key, value] of Object.entries(patch)) {
        result[key] = isPlain(value) && isPlain(result[key]) ? deepMerge(result[key], value) : value;
    }
    return result;
}

// Applique un fichier importé. Retourne { applied: [clés], refused: [{ key, reason }], ignored: [clés] }.
// Une clé refusée n'empêche pas les autres ; rien n'est écrit pour elle. Les anciens exports (à plat) sont acceptés.
function importSettings(imported, guild, config) {
    if (!isPlain(imported)) throw new Error('Contenu JSON invalide');
    const source = isPlain(imported.settings) ? imported.settings : imported;
    const context = { guild, config };
    const applied = [];
    const refused = [];
    const ignored = Object.keys(source).filter((key) => !hasOwn(SETTINGS, key) && key !== 'kernel');

    for (const [key, check] of Object.entries(SETTINGS)) {
        if (!hasOwn(source, key)) continue;
        const result = check(source[key], context);
        if (!result.ok) { refused.push({ key, reason: result.reason }); continue; }
        if (MERGED.has(key)) config[key] = deepMerge(config[key], result.value);
        else config[key] = result.value;
        applied.push(key);
        if (result.dropped) refused.push({ key, reason: `${result.dropped} entrée(s) invalide(s) écartée(s)` });
    }
    // Une autre chaîne ou un autre compte : l'état "en direct" de l'ancien ne vaut plus.
    if (applied.includes('twitchUsername')) config.twitchLive = false;
    if (applied.includes('youtubeChannelId')) { config.youtubeLive = false; config.youtubeLastVideoId = null; }
    return { applied, refused, ignored };
}

module.exports = { SETTINGS, exportSettings, importSettings };
