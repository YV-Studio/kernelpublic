'use strict';

const {
    EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
} = require('discord.js');
const { replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted, actorCanAssignRole } = require('../utils/permissions');
const { truncate } = require('../utils/text');

const MAX_ROLES = 5;

module.exports = {
    name: 'rolemenu',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;

        const channel = interaction.options.getChannel('salon');
        const title = interaction.options.getString('titre');
        const roleIds = [...new Set([...interaction.options.getString('roles').matchAll(/\d{17,20}/g)].map((match) => match[0]))];
        const roles = roleIds.map((id) => interaction.guild.roles.cache.get(id)).filter(Boolean);

        if (roles.length === 0) return replyEphemeral(interaction, 'Aucun rôle valide trouvé. Mentionne les rôles avec @.');
        if (roles.length > MAX_ROLES) return replyEphemeral(interaction, `Maximum ${MAX_ROLES} rôles par menu.`);
        const forbidden = roles.filter((role) => !actorCanAssignRole(interaction, role) || !role.editable);
        if (forbidden.length > 0) {
            return replyEphemeral(interaction, `Ces rôles ne peuvent pas être distribués (géré par une intégration, ou placé trop haut dans la hiérarchie) : ${forbidden.map((role) => role.name).join(', ')}`);
        }

        const menu = new StringSelectMenuBuilder()
            .setCustomId('rolemenu')
            .setPlaceholder('Choisis un ou plusieurs rôles...')
            .setMinValues(0)
            .setMaxValues(roles.length)
            .addOptions(roles.map((role) => new StringSelectMenuOptionBuilder()
                .setLabel(truncate(role.name, 100))
                .setValue(role.id)
                .setDescription(truncate(`Attribuer / retirer le rôle ${role.name}`, 100))));

        const sent = await channel.send({
            embeds: [new EmbedBuilder().setTitle(title).setDescription(roles.map((role) => `- ${role}`).join('\n')).setColor('#00FFBB').setTimestamp()],
            components: [new ActionRowBuilder().addComponents(menu)],
        }).catch(() => null);

        return replyEphemeral(interaction, sent ? `Menu de rôles créé dans ${channel}.` : `Impossible d'envoyer le menu dans ${channel} (permissions manquantes ?).`);
    },
};
