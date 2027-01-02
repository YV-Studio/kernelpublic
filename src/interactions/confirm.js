'use strict';

const crypto = require('crypto');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL } = require('../utils/replies');
const logger = require('../utils/logger');
const { errorCode, describeError } = require('../utils/errorCodes');

const PREFIX = 'confirm';
const LIFETIME_MS = 60 * 1000;

const pending = new Map(); // identifiant -> { userId, run, timer, interaction }

// Demande une confirmation par boutons avant une action de masse (verrouiller ou cacher tous les salons).
// `run` ne s'exécute que si l'auteur de la commande clique sur "Confirmer" dans la minute.
// `run` reçoit le message de confirmation à modifier via interaction.editReply (les boutons sont déjà retirés).
// `always` : la confirmation reste utilisable en message privé et par une personne exclue du bot (droits sur ses données).
async function askConfirmation(interaction, { title, description, run, flags, always = false }) {
    const id = crypto.randomBytes(6).toString('hex');
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`${PREFIX}:ok:${id}`).setLabel('Confirmer').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`${PREFIX}:no:${id}`).setLabel('Annuler').setStyle(ButtonStyle.Secondary)
    );
    await interaction.reply({
        embeds: [new EmbedBuilder()
            .setTitle(title)
            .setDescription(description)
            .setColor(COLORS.warning)
            .setFooter({ text: 'Seul l\'auteur de la commande peut répondre, dans la minute.' })],
        components: [row],
        ...(flags ? { flags } : {}),
    });

    const timer = setTimeout(() => {
        if (!pending.delete(id)) return;
        interaction.editReply({ content: 'Confirmation expirée : rien n\'a été modifié.', embeds: [], components: [] }).catch(() => {});
    }, LIFETIME_MS);
    timer.unref();
    pending.set(id, { userId: interaction.user.id, run, timer, interaction, always });
}

// Gère les clics sur les boutons de confirmation. Retourne true si l'interaction a été traitée.
async function handle(interaction) {
    if (!interaction.isButton() || !interaction.customId.startsWith(`${PREFIX}:`)) return false;

    const [, action, id] = interaction.customId.split(':');
    const entry = pending.get(id);
    if (!entry) {
        await interaction.reply({ content: 'Cette confirmation a expiré. Relance la commande.', flags: EPHEMERAL });
        return true;
    }
    if (interaction.user.id !== entry.userId) {
        await interaction.reply({ content: 'Seul l\'auteur de la commande peut répondre.', flags: EPHEMERAL });
        return true;
    }

    pending.delete(id);
    clearTimeout(entry.timer);
    if (action !== 'ok') {
        await interaction.update({ content: 'Annulé : rien n\'a été modifié.', embeds: [], components: [] });
        return true;
    }

    await interaction.update({ content: 'En cours...', embeds: [], components: [] });
    try {
        await entry.run();
    } catch (error) {
        logger.error('confirm', `Erreur ${errorCode(error)} sur une action confirmée`, error);
        await entry.interaction.editReply({ content: `${describeError(error)} L'opération s'est arrêtée : vérifie l'état des salons.`, embeds: [] });
    }
    return true;
}

const isAlwaysAllowed = (interaction) => Boolean(interaction.isButton() && interaction.customId.startsWith(`${PREFIX}:`)
    && pending.get(interaction.customId.split(':')[2])?.always);

module.exports = { askConfirmation, handle, isAlwaysAllowed };
