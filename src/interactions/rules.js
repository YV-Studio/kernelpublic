'use strict';

// Boutons et formulaire du règlement : accepter (tout le monde), modifier (administrateurs).

const { ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPermitted } = require('../utils/permissions');
const { replyEphemeral } = require('../utils/replies');
const { ACCEPT_ID, EDIT_ID, MODAL_ID, LIMITS, refreshPublishedRules } = require('../services/rules');

async function accept(interaction) {
    const { rules } = getGuildConfig(interaction.guild.id);
    if (!rules.roleId) return replyEphemeral(interaction, 'Merci d\'avoir accepté le règlement !');

    const role = interaction.guild.roles.cache.get(rules.roleId);
    if (!role) return replyEphemeral(interaction, 'Le rôle d\'acceptation est introuvable : préviens un administrateur.');
    if (interaction.member.roles.cache.has(role.id)) return replyEphemeral(interaction, 'Tu as déjà accepté le règlement.');

    try {
        await interaction.member.roles.add(role, 'Règlement accepté');
    } catch {
        return replyEphemeral(interaction, 'Je n\'ai pas pu te donner le rôle : un administrateur doit placer mon rôle au-dessus de **' + role.name + '**.');
    }
    return replyEphemeral(interaction, `Règlement accepté, bienvenue ! Tu as reçu le rôle **${role.name}**.`);
}

const field = (id, label, style, maxLength, value, required = true) => {
    const input = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setMaxLength(maxLength).setRequired(required);
    if (value) input.setValue(value.slice(0, maxLength));
    return new ActionRowBuilder().addComponents(input);
};

// Ouvre le formulaire prérempli avec le règlement actuel.
async function openEditor(interaction) {
    if (await denyUnlessPermitted(interaction, 'Administrator')) return;
    const { rules } = getGuildConfig(interaction.guild.id);
    await interaction.showModal(new ModalBuilder()
        .setCustomId(MODAL_ID)
        .setTitle('Modifier le règlement')
        .addComponents(
            field('title', 'Titre', TextInputStyle.Short, LIMITS.title, rules.title),
            field('text', 'Texte du règlement', TextInputStyle.Paragraph, LIMITS.text, rules.text),
            field('confirmation', 'Phrase sous le règlement (facultatif)', TextInputStyle.Short, LIMITS.confirmation, rules.confirmation, false),
            field('button', 'Texte du bouton', TextInputStyle.Short, LIMITS.buttonLabel, rules.buttonLabel)
        ));
}

async function saveEditor(interaction) {
    if (await denyUnlessPermitted(interaction, 'Administrator')) return;
    const value = (id) => interaction.fields.getTextInputValue(id).trim();
    const title = value('title');
    const text = value('text');
    const buttonLabel = value('button');
    if (!title || !text || !buttonLabel) return replyEphemeral(interaction, 'Le titre, le texte et le bouton ne peuvent pas être vides. Rouvre le formulaire pour réessayer.');

    const { rules } = getGuildConfig(interaction.guild.id);
    Object.assign(rules, { title, text, confirmation: value('confirmation'), buttonLabel });
    saveGuildConfig(interaction.guild.id);

    const updated = await refreshPublishedRules(interaction.guild, rules);
    return replyEphemeral(interaction, updated
        ? `Règlement mis à jour. Le message publié dans <#${rules.channelId}> a été modifié.`
        : 'Règlement mis à jour. Publie-le avec `k!reglement publier` (ou republie-le si tu l\'avais supprimé).');
}

async function handle(interaction) {
    if (interaction.isButton() && interaction.customId === ACCEPT_ID) return accept(interaction).then(() => true);
    if (interaction.isButton() && interaction.customId === EDIT_ID) return openEditor(interaction).then(() => true);
    if (interaction.isModalSubmit() && interaction.customId === MODAL_ID) return saveEditor(interaction).then(() => true);
    return false;
}

module.exports = { handle };
