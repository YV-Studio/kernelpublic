'use strict';

const { EmbedBuilder } = require('discord.js');
const { replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted, actorCanAssignRole } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

module.exports = {
    name: 'temprole',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'ManageRoles')) return;

        const target = await interaction.guild.members.fetch(interaction.options.getUser('membre').id).catch(() => null);
        if (!target) return replyEphemeral(interaction, 'Membre introuvable.');
        const role = interaction.options.getRole('role');
        const hours = interaction.options.getInteger('heures');
        const minutes = interaction.options.getInteger('minutes') ?? 0;
        if (hours * 60 + minutes < 1) return replyEphemeral(interaction, 'Donne une durée d\'au moins 1 minute.');

        // Sans cette vérification, un modérateur pourrait s'octroyer (ou octroyer) un rôle supérieur au sien via le bot.
        if (!actorCanAssignRole(interaction, role)) return replyEphemeral(interaction, 'Tu ne peux pas attribuer ce rôle (rôle supérieur ou égal au tien, ou géré par une intégration).');
        if (!role.editable) return replyEphemeral(interaction, 'Je ne peux pas attribuer ce rôle : mon rôle doit être placé au-dessus.');

        const expiresAt = Date.now() + (hours * 60 + minutes) * 60 * 1000;
        try {
            await target.roles.add(role);
        } catch {
            return replyEphemeral(interaction, 'Impossible d\'attribuer ce rôle.');
        }

        const config = getGuildConfig(interaction.guild.id);
        config.tempRoles = config.tempRoles.filter((entry) => !(entry.userId === target.id && entry.roleId === role.id));
        config.tempRoles.push({ userId: target.id, roleId: role.id, guildId: interaction.guild.id, expiresAt });
        saveGuildConfig(interaction.guild.id);

        return interaction.reply({ embeds: [
            new EmbedBuilder()
                .setTitle('Rôle temporaire attribué')
                .addFields(
                    { name: 'Membre', value: `${target}`, inline: true },
                    { name: 'Rôle', value: `${role}`, inline: true },
                    { name: 'Expire', value: `<t:${Math.floor(expiresAt / 1000)}:R>`, inline: true },
                )
                .setColor('#FFA500')
                .setTimestamp(),
        ] });
    },
};
