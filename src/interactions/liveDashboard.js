'use strict';

const {
    EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder,
    TextInputStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, ChannelSelectMenuBuilder,
    RoleSelectMenuBuilder, ChannelType,
} = require('discord.js');
const { denyUnlessPermitted } = require('../utils/permissions');
const { buildProRequiredEmbed } = require('../utils/embeds');
const { applyTemplate } = require('../utils/text');
const { EPHEMERAL } = require('../utils/replies');
const { describePing } = require('../services/liveAlerts');

// Fabrique le tableau de bord interactif d'une plateforme d'alertes de live (Twitch, YouTube).
// Les deux plateformes partagent la même interface ; seul le "sujet" surveillé (pseudo ou chaîne)
// et le modèle de message changent.
function createLiveDashboard(platform) {
    const id = (suffix) => `${platform.key}_${suffix}`;
    const f = platform.fields;

    function build(guild, config) {
        const channel = config[f.channelId] ? guild.channels.cache.get(config[f.channelId]) : null;
        const active = platform.subject.isSet(config) && config[f.channelId];
        const preview = [
            applyTemplate(config[f.title] || platform.defaults.title, platform.previewVars(config)),
            applyTemplate(config[f.message] || platform.defaults.message, platform.previewVars(config)),
        ].join('\n');

        const embed = new EmbedBuilder()
            .setTitle(`Configuration des alertes ${platform.label}`)
            .setDescription(platform.description)
            .addFields(
                { name: platform.subject.label, value: platform.subject.display(config), inline: true },
                { name: 'Salon d\'alerte', value: channel ? `${channel}` : 'Non défini', inline: true },
                { name: 'Ping', value: describePing(config[f.ping]), inline: true },
                { name: 'État', value: active ? 'Alertes activées' : 'Alertes inactives', inline: true },
                { name: 'En ce moment', value: config[f.live] ? 'En live' : 'Hors ligne', inline: true },
                { name: 'Identifiants API', value: platform.credentials.ok() ? 'OK' : platform.credentials.missing, inline: true },
                { name: 'Variables du message', value: platform.variables },
                { name: 'Aperçu du message d\'alerte', value: preview.slice(0, 1000) },
            )
            .setColor(platform.color)
            .setFooter({ text: 'Utilise les menus ci-dessous pour tout configurer.' })
            .setTimestamp();

        const buttons = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(id('set_subject')).setLabel(platform.subject.buttonLabel).setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId(id('set_message')).setLabel('Message d\'alerte').setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId(id('refresh')).setLabel('Rafraîchir').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId(id('disable')).setLabel('Désactiver').setStyle(ButtonStyle.Danger)
        );
        const channelRow = new ActionRowBuilder().addComponents(
            new ChannelSelectMenuBuilder()
                .setCustomId(id('select_channel'))
                .setPlaceholder('Choisir le salon d\'alerte')
                .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        );
        const roleRow = new ActionRowBuilder().addComponents(
            new RoleSelectMenuBuilder().setCustomId(id('select_role')).setPlaceholder('Ping : choisir un rôle à mentionner (optionnel)')
        );
        const pingRow = new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder()
                .setCustomId(id('select_ping'))
                .setPlaceholder('Ping : aucun / @everyone / @here')
                .addOptions(
                    new StringSelectMenuOptionBuilder().setLabel('Aucun ping').setValue('none'),
                    new StringSelectMenuOptionBuilder().setLabel('@everyone').setValue('everyone'),
                    new StringSelectMenuOptionBuilder().setLabel('@here').setValue('here')
                )
        );
        return { embeds: [embed], components: [buttons, channelRow, roleRow, pingRow] };
    }

    async function handle(interaction, config, saveConfig) {
        const customId = interaction.customId || '';
        if (!customId.startsWith(`${platform.key}_`)) return false;
        if (await denyUnlessPermitted(interaction, 'Administrator')) return true;
        if (!config.isPro) {
            await interaction.reply({ embeds: [buildProRequiredEmbed()], flags: EPHEMERAL });
            return true;
        }
        const refresh = () => interaction.update(build(interaction.guild, config));

        if (customId === id('set_subject')) {
            const modal = new ModalBuilder().setCustomId(id('modal_subject')).setTitle(platform.subject.modalTitle);
            const subjectInput = new TextInputBuilder()
                .setCustomId(id('subject_input'))
                .setLabel(platform.subject.inputLabel)
                .setStyle(TextInputStyle.Short)
                .setRequired(true)
                .setMaxLength(platform.subject.maxLength)
                .setValue(platform.subject.currentInput(config));
            if (platform.subject.inputPlaceholder) subjectInput.setPlaceholder(platform.subject.inputPlaceholder);
            modal.addComponents(new ActionRowBuilder().addComponents(subjectInput));
            await interaction.showModal(modal);
            return true;
        }

        if (customId === id('modal_subject')) {
            const raw = interaction.fields.getTextInputValue(id('subject_input')).trim();
            await interaction.deferUpdate();
            const result = await platform.subject.apply(config, raw);
            if (result?.error) {
                await interaction.followUp({ content: result.error, flags: EPHEMERAL });
                return true;
            }
            config[f.live] = false; // force une nouvelle alerte même si un live est déjà en cours
            saveConfig();
            await interaction.editReply(build(interaction.guild, config));
            if (result?.notice) await interaction.followUp({ content: result.notice, flags: EPHEMERAL });
            return true;
        }

        if (customId === id('set_message')) {
            const modal = new ModalBuilder().setCustomId(id('modal_message')).setTitle('Message d\'alerte personnalisé');
            modal.addComponents(
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder().setCustomId(id('title_input')).setLabel('Titre de l\'alerte').setStyle(TextInputStyle.Short)
                        .setRequired(false).setMaxLength(256).setValue(config[f.title] || platform.defaults.title)
                ),
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder().setCustomId(id('message_input')).setLabel('Message d\'alerte').setStyle(TextInputStyle.Paragraph)
                        // Le libellé d'un champ est limité à 45 caractères par Discord (celui-ci en faisait plus de 50 et le bouton plantait) :
                        // la liste des variables est dans l'exemple et sur l'écran de configuration.
                        .setPlaceholder(`Variables : ${platform.variables}`.slice(0, 100))
                        .setRequired(false).setMaxLength(1000).setValue(config[f.message] || platform.defaults.message)
                )
            );
            await interaction.showModal(modal);
            return true;
        }

        if (customId === id('modal_message')) {
            const title = interaction.fields.getTextInputValue(id('title_input')).trim();
            const message = interaction.fields.getTextInputValue(id('message_input')).trim();
            // Vide ou identique au modèle par défaut : on revient au comportement par défaut.
            config[f.title] = title && title !== platform.defaults.title ? title : null;
            config[f.message] = message && message !== platform.defaults.message ? message : null;
            saveConfig();
            await refresh();
            return true;
        }

        if (customId === id('select_channel')) {
            config[f.channelId] = interaction.values[0];
            config[f.live] = false;
            saveConfig();
            await refresh();
            return true;
        }

        if (customId === id('select_role') || customId === id('select_ping')) {
            config[f.ping] = interaction.values[0]; // ID d'un rôle, 'none', 'everyone' ou 'here'
            saveConfig();
            await refresh();
            return true;
        }

        if (customId === id('refresh')) {
            await refresh();
            return true;
        }

        if (customId === id('disable')) {
            config[f.channelId] = null;
            config[f.live] = false;
            saveConfig();
            await refresh();
            return true;
        }
        return false;
    }

    return { handle, build };
}

module.exports = { createLiveDashboard };
