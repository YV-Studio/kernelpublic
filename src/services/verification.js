'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const client = require('../client');
const { COLORS } = require('../utils/embeds');
const { time } = require('../config');
const { getGuildConfig } = require('../storage/guildConfig');
const { normalize } = require('./textMatch');
const captcha = require('./captcha');
const { sendLog } = require('./modLog');
const logger = require('../utils/logger');

const BUTTON_ID = 'verif_go';
const MODAL_ID = 'verif_modal';
const CAPTCHA_ENTER_ID = 'verif_enter';
const CAPTCHA_NEW_ID = 'verif_new';
const CAPTCHA_MODAL_ID = 'verif_captcha_modal';
const CAPTCHA_FIELD = 'code';
const CAPTCHA_TTL_MS = 5 * time.MINUTE;
const CAPTCHA_NEW_COOLDOWN_MS = 3000;
const MAX_CAPTCHAS_PER_WINDOW = 6;
const ANSWER_FIELD = 'answer';
const MAX_KICKS_PER_RUN = 10;
const MAX_WRONG = 3;
const WRONG_WINDOW_MS = 10 * time.MINUTE;

const wrongTries = new Map(); // "guildId:userId" -> [horodatages]

function buildPanel(config) {
    const v = config.verification;
    const how = v.mode === 'captcha' ? 'Appuie sur le bouton, recopie le code de l\'image (lettres et chiffres) et tu auras accès à tout le serveur.'
        : v.mode === 'question' ? 'Appuie sur le bouton et réponds à la question pour accéder au serveur.' : 'Appuie sur le bouton pour accéder au serveur.';
    return {
        embeds: [new EmbedBuilder().setTitle('Vérification').setDescription(how).setColor(COLORS.primary)],
        components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(BUTTON_ID).setLabel('Me vérifier').setStyle(ButtonStyle.Success)
        )],
    };
}

// ----- Captcha en image -----
const challenges = new Map(); // "serveur:membre" -> { code, expires, issuedAt }
const issued = new Map();     // "serveur:membre" -> horodatages des images demandées (limite de demandes)

const challengeKey = (guildId, userId) => `${guildId}:${userId}`;

// Crée une nouvelle image pour ce membre (l'ancienne code n'est plus valable). Retourne { png } ou { error }.
function issueCaptcha(guildId, userId, createChallenge = captcha.createChallenge) {
    const key = challengeKey(guildId, userId);
    const now = Date.now();
    const recent = (issued.get(key) || []).filter((t) => now - t < WRONG_WINDOW_MS);
    if (recent.length && now - recent[recent.length - 1] < CAPTCHA_NEW_COOLDOWN_MS) return { error: 'Attends quelques secondes avant de demander une nouvelle image.' };
    if (recent.length >= MAX_CAPTCHAS_PER_WINDOW) return { error: 'Trop de nouvelles images demandées. Réessaie dans 10 minutes.' };
    issued.set(key, [...recent, now]);
    if (issued.size > 2000) for (const [k, list] of issued) if (!list.some((t) => now - t < WRONG_WINDOW_MS)) issued.delete(k);

    const challenge = createChallenge();
    challenges.set(key, { code: challenge.code, expires: now + CAPTCHA_TTL_MS });
    if (challenges.size > 2000) for (const [k, entry] of challenges) if (entry.expires < now) challenges.delete(k);
    return { png: challenge.png };
}

// Vérifie la réponse. Le code ne sert qu'une fois : une mauvaise réponse oblige à demander une nouvelle image.
// Retourne 'ok', 'wrong' ou 'expired'.
function checkCaptcha(guildId, userId, answer) {
    const key = challengeKey(guildId, userId);
    const entry = challenges.get(key);
    if (!entry || entry.expires < Date.now()) { challenges.delete(key); return 'expired'; }
    challenges.delete(key);
    return captcha.codeMatches(entry.code, answer) ? 'ok' : 'wrong';
}

function accountAgeDays(user) {
    return Math.floor((Date.now() - user.createdTimestamp) / time.DAY);
}

// Le compte est-il trop récent ? Retourne le nombre de jours à attendre, ou 0 si c'est bon.
function daysToWait(config, user) {
    const min = config.verification.minAccountDays;
    if (!min) return 0;
    return Math.max(0, min - accountAgeDays(user));
}

function tooManyWrong(guildId, userId) {
    const key = `${guildId}:${userId}`;
    const recent = (wrongTries.get(key) || []).filter((t) => Date.now() - t < WRONG_WINDOW_MS);
    wrongTries.set(key, recent);
    return recent.length >= MAX_WRONG;
}

function noteWrong(guildId, userId) {
    const key = `${guildId}:${userId}`;
    wrongTries.set(key, [...(wrongTries.get(key) || []), Date.now()]);
}

function clearWrong(guildId, userId) {
    wrongTries.delete(`${guildId}:${userId}`);
}

function answerMatches(config, given) {
    const expected = normalize(config.verification.answer).trim();
    return expected.length > 0 && normalize(given).trim() === expected;
}

// Donne le rôle de vérification. Retourne null si tout va bien, sinon un texte d'erreur pour le membre.
async function grantRole(member, config) {
    const role = member.guild.roles.cache.get(config.verification.roleId);
    if (!role) return 'Le rôle de vérification est introuvable : préviens un administrateur.';
    if (member.roles.cache.has(role.id)) return 'Tu es déjà vérifié.';
    try {
        await member.roles.add(role, 'Vérification réussie');
    } catch {
        return `Je n'ai pas pu te donner le rôle : un administrateur doit placer mon rôle au-dessus de **${role.name}**.`;
    }
    return null;
}

// Expulse les membres arrivés après l'activation de la vérification qui ne se sont pas vérifiés à temps.
// Ne touche jamais aux membres arrivés avant l'activation, aux bots, ni au staff.
async function kickUnverified(guild, config) {
    const v = config.verification;
    if (!config.isPro || !v.enabled || !v.kickAfterHours || !v.roleId || !guild.roles.cache.has(v.roleId)) return 0;
    const limit = Date.now() - v.kickAfterHours * time.HOUR;
    let kicked = 0;
    for (const member of guild.members.cache.values()) {
        if (kicked >= MAX_KICKS_PER_RUN) break;
        if (member.user.bot || member.roles.cache.has(v.roleId)) continue;
        if (!member.joinedTimestamp || member.joinedTimestamp < v.enabledAt || member.joinedTimestamp > limit) continue;
        if (member.permissions?.has('Administrator') || member.id === guild.ownerId || !member.kickable) continue;
        await member.send(`Tu as été retiré de **${guild.name}** : tu ne t'es pas vérifié dans les ${v.kickAfterHours} heure(s). Tu peux revenir et te vérifier.`).catch(() => {});
        const done = await member.kick(`Non vérifié après ${v.kickAfterHours} h`).then(() => true, () => false);
        if (done) kicked++;
    }
    if (kicked) {
        await sendLog(guild, new EmbedBuilder()
            .setTitle('Membres non vérifiés expulsés')
            .setDescription(`**${kicked}** membre(s) expulsé(s) : pas de vérification dans les ${v.kickAfterHours} heure(s).`)
            .setColor(COLORS.warning)
            .setTimestamp());
    }
    return kicked;
}

async function kickUnverifiedAll() {
    for (const guild of client.guilds.cache.values()) {
        await kickUnverified(guild, getGuildConfig(guild.id)).catch((error) => logger.error('verification', `Expulsion impossible sur ${guild.id}`, error));
    }
}

// Pendant un raid : un compte plus récent que l'âge minimum est expulsé dès son arrivée.
async function rejectYoungDuringRaid(member, config) {
    const v = config.verification;
    if (!config.isPro || !v.enabled || !v.minAccountDays || member.user.bot) return false;
    if (!config.raidLock || config.raidLock.until <= Date.now()) return false;
    if (daysToWait(config, member.user) === 0) return false;
    await member.send(`Tu ne peux pas rejoindre **${member.guild.name}** pour le moment : ton compte est trop récent. Réessaie plus tard.`).catch(() => {});
    const done = await member.kick('Compte trop récent pendant un raid').then(() => true, () => false);
    if (done) {
        await sendLog(member.guild, new EmbedBuilder()
            .setTitle('Compte récent expulsé (raid)')
            .setDescription(`${member.user.tag} : compte de ${accountAgeDays(member.user)} jour(s), minimum ${v.minAccountDays}.`)
            .setColor(COLORS.warning)
            .setTimestamp());
    }
    return done;
}

module.exports = { CAPTCHA_ENTER_ID, CAPTCHA_NEW_ID, CAPTCHA_MODAL_ID, CAPTCHA_FIELD, CAPTCHA_TTL_MS, issueCaptcha, checkCaptcha, BUTTON_ID, MODAL_ID, ANSWER_FIELD, MAX_WRONG, buildPanel, daysToWait, tooManyWrong, noteWrong, clearWrong, answerMatches, grantRole, kickUnverified, kickUnverifiedAll, rejectYoungDuringRaid };
