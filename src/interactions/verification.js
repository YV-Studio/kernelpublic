'use strict';

// Bouton « Me vérifier » (et formulaire de réponse en mode question).

const { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const { getGuildConfig } = require('../storage/guildConfig');
const { replyEphemeral, EPHEMERAL } = require('../utils/replies');
const v = require('../services/verification');
const setup = require('../services/verificationSetup');

function unavailable(config) {
    if (!config.isPro || !config.verification.enabled) return 'La vérification n\'est pas active sur ce serveur.';
    return null;
}

async function start(interaction) {
    const config = getGuildConfig(interaction.guild.id);
    const problem = unavailable(config);
    if (problem) return replyEphemeral(interaction, problem);

    if (interaction.member.roles.cache.has(config.verification.roleId)) return replyEphemeral(interaction, 'Tu es déjà vérifié.');
    const wait = v.daysToWait(config, interaction.user);
    if (wait > 0) return replyEphemeral(interaction, `Ton compte Discord est trop récent. Reviens dans ${wait} jour(s).`);
    if (v.tooManyWrong(interaction.guild.id, interaction.user.id)) return replyEphemeral(interaction, 'Trop de mauvaises réponses. Réessaie dans 10 minutes.');

    if (config.verification.mode === 'captcha') return sendCaptcha(interaction, 'reply');

    if (config.verification.mode === 'question') {
        if (!config.verification.question || !config.verification.answer) return replyEphemeral(interaction, 'La question n\'est pas réglée : préviens un administrateur.');
        const input = new TextInputBuilder()
            .setCustomId(v.ANSWER_FIELD)
            .setLabel(config.verification.question.slice(0, 45))
            .setStyle(TextInputStyle.Short)
            .setMaxLength(100)
            .setRequired(true);
        return interaction.showModal(new ModalBuilder().setCustomId(v.MODAL_ID).setTitle('Vérification').addComponents(new ActionRowBuilder().addComponents(input)));
    }

    const error = await v.grantRole(interaction.member, config);
    return replyEphemeral(interaction, error || 'Vérifié, bienvenue !');
}

const CAPTCHA_TEXT = 'Recopie le code de l’image : 6 caractères (lettres et chiffres), les majuscules ne comptent pas. Il est valable 5 minutes et ne sert qu’une fois.';

function captchaPayload(png) {
    return {
        content: CAPTCHA_TEXT,
        files: [new AttachmentBuilder(png, { name: 'captcha.png' })],
        components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(v.CAPTCHA_ENTER_ID).setLabel('Saisir le code').setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId(v.CAPTCHA_NEW_ID).setLabel('Nouvelle image').setStyle(ButtonStyle.Secondary)
        )],
    };
}

// Mêmes contrôles à chaque étape : le bouton du panneau ne suffit pas, chaque clic est revérifié.
function captchaBlocked(interaction, config) {
    const problem = unavailable(config);
    if (problem) return problem;
    if (config.verification.mode !== 'captcha') return 'Cette vérification a changé : utilise de nouveau le bouton « Me vérifier ».';
    if (interaction.member.roles.cache.has(config.verification.roleId)) return 'Tu es déjà vérifié.';
    const wait = v.daysToWait(config, interaction.user);
    if (wait > 0) return `Ton compte Discord est trop récent. Reviens dans ${wait} jour(s).`;
    if (v.tooManyWrong(interaction.guild.id, interaction.user.id)) return 'Trop de mauvaises réponses. Réessaie dans 10 minutes.';
    return null;
}

async function sendCaptcha(interaction, how) {
    const config = getGuildConfig(interaction.guild.id);
    const blocked = captchaBlocked(interaction, config);
    if (blocked) return how === 'update' ? interaction.update({ content: blocked, files: [], attachments: [], components: [] }) : replyEphemeral(interaction, blocked);
    const issued = v.issueCaptcha(interaction.guild.id, interaction.user.id);
    if (issued.error) return how === 'update' ? interaction.reply({ content: issued.error, flags: EPHEMERAL }) : replyEphemeral(interaction, issued.error);
    const payload = captchaPayload(issued.png);
    if (how === 'update') return interaction.update({ ...payload, attachments: [] });
    return interaction.reply({ ...payload, flags: EPHEMERAL });
}

async function enterCaptcha(interaction) {
    const config = getGuildConfig(interaction.guild.id);
    const blocked = captchaBlocked(interaction, config);
    if (blocked) return replyEphemeral(interaction, blocked);
    const input = new TextInputBuilder().setCustomId(v.CAPTCHA_FIELD).setLabel('Code de l’image').setStyle(TextInputStyle.Short)
        .setMinLength(1).setMaxLength(16).setRequired(true);
    return interaction.showModal(new ModalBuilder().setCustomId(v.CAPTCHA_MODAL_ID).setTitle('Vérification').addComponents(new ActionRowBuilder().addComponents(input)));
}

async function submitCaptcha(interaction) {
    const config = getGuildConfig(interaction.guild.id);
    const blocked = captchaBlocked(interaction, config);
    if (blocked) return replyEphemeral(interaction, blocked);
    const result = v.checkCaptcha(interaction.guild.id, interaction.user.id, interaction.fields.getTextInputValue(v.CAPTCHA_FIELD));
    if (result === 'expired') return replyEphemeral(interaction, 'Ce code a expiré (ou a déjà été utilisé). Appuie de nouveau sur « Me vérifier » pour une nouvelle image.');
    if (result === 'wrong') {
        v.noteWrong(interaction.guild.id, interaction.user.id);
        return replyEphemeral(interaction, 'Mauvais code. Appuie de nouveau sur « Me vérifier » : tu auras une nouvelle image.');
    }
    v.clearWrong(interaction.guild.id, interaction.user.id);
    const error = await v.grantRole(interaction.member, config);
    return replyEphemeral(interaction, error || 'Bon code, bienvenue ! Tu as maintenant accès au serveur.');
}

// Boutons de confirmation de l'installation (réservés aux administrateurs, revérifiés au clic).
async function setupButton(interaction) {
    const isAdmin = interaction.guild.ownerId === interaction.user.id || interaction.memberPermissions?.has('Administrator');
    if (!isAdmin) return replyEphemeral(interaction, 'Réservé aux administrateurs.');
    const config = getGuildConfig(interaction.guild.id);
    if (!config.isPro) return replyEphemeral(interaction, 'La vérification est un avantage Pro.');
    await interaction.update({ content: 'En cours...', components: [] });
    const [, kind, channelId] = interaction.customId.split(':');
    const text = kind === 'install'
        ? await setup.runInstall(interaction.guild, config, channelId, interaction.user.id)
        : await setup.runGiveRole(interaction.guild, config, interaction.channel);
    return interaction.editReply({ content: text, components: [] });
}

async function submit(interaction) {
    const config = getGuildConfig(interaction.guild.id);
    const problem = unavailable(config);
    if (problem) return replyEphemeral(interaction, problem);
    if (v.daysToWait(config, interaction.user) > 0) return replyEphemeral(interaction, 'Ton compte Discord est trop récent.');
    if (v.tooManyWrong(interaction.guild.id, interaction.user.id)) return replyEphemeral(interaction, 'Trop de mauvaises réponses. Réessaie dans 10 minutes.');

    if (!v.answerMatches(config, interaction.fields.getTextInputValue(v.ANSWER_FIELD))) {
        v.noteWrong(interaction.guild.id, interaction.user.id);
        return replyEphemeral(interaction, 'Mauvaise réponse. Relis le règlement et réessaie.');
    }
    v.clearWrong(interaction.guild.id, interaction.user.id);
    const error = await v.grantRole(interaction.member, config);
    return replyEphemeral(interaction, error || 'Bonne réponse, bienvenue !');
}

async function handle(interaction) {
    if (interaction.isButton()) {
        if (interaction.customId === v.BUTTON_ID) return start(interaction).then(() => true);
        if (interaction.customId === v.CAPTCHA_ENTER_ID) return enterCaptcha(interaction).then(() => true);
        if (interaction.customId === v.CAPTCHA_NEW_ID) return sendCaptcha(interaction, 'update').then(() => true);
        if (interaction.customId.startsWith(setup.CONFIRM_PREFIX)) return setupButton(interaction).then(() => true);
    }
    if (interaction.isModalSubmit()) {
        if (interaction.customId === v.MODAL_ID) return submit(interaction).then(() => true);
        if (interaction.customId === v.CAPTCHA_MODAL_ID) return submitCaptcha(interaction).then(() => true);
    }
    return false;
}

module.exports = { handle };
