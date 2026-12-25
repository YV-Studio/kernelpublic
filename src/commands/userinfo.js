'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { replyEphemeral } = require('../utils/replies');

const unix = (date) => Math.floor(date.getTime() / 1000);

module.exports = {
    name: 'userinfo',
    async execute(interaction) {
        const user = interaction.options.getUser('membre') || interaction.user;
        const created = unix(user.createdAt);

        // En message privé : pas de serveur, donc seulement le profil Discord.
        if (!interaction.guild) {
            return interaction.reply({ embeds: [
                new EmbedBuilder()
                    .setTitle(`Profil de ${user.username}`)
                    .setThumbnail(user.displayAvatarURL())
                    .setColor(COLORS.primary)
                    .addFields(
                        { name: 'ID', value: `\`${user.id}\``, inline: true },
                        { name: 'Bot', value: user.bot ? 'Oui' : 'Non', inline: true },
                        { name: 'Compte créé', value: `<t:${created}:F> (<t:${created}:R>)` },
                    )
                    .setTimestamp(),
            ] });
        }

        const member = await interaction.guild.members.fetch(user.id).catch(() => null);
        if (!member) return replyEphemeral(interaction, 'Membre introuvable.');

        const roles = member.roles.cache.filter((role) => role.id !== interaction.guild.id).map((role) => role.toString());
        const fields = [
            { name: 'ID', value: `\`${user.id}\``, inline: true },
            { name: 'Bot', value: user.bot ? 'Oui' : 'Non', inline: true },
            { name: 'Compte créé', value: `<t:${created}:F> (<t:${created}:R>)` },
        ];
        if (member.joinedAt) {
            const joined = unix(member.joinedAt);
            fields.push({ name: 'A rejoint le serveur', value: `<t:${joined}:F> (<t:${joined}:R>)` });
        }
        fields.push(
            { name: 'Booster', value: member.premiumSince ? `Oui (<t:${unix(member.premiumSince)}:R>)` : 'Non', inline: true },
            { name: `Rôles (${roles.length})`, value: roles.length ? roles.join(', ').slice(0, 1024) : 'Aucun' }
        );

        return interaction.reply({ embeds: [
            new EmbedBuilder()
                .setTitle(`Profil de ${user.username}`)
                .setThumbnail(user.displayAvatarURL())
                // displayColor vaut 0 quand le membre n'a aucun rôle coloré : on garde alors la couleur par défaut.
                .setColor(member.displayColor || COLORS.primary)
                .addFields(fields)
                .setFooter({ text: `Demandé par ${interaction.user.tag}` })
                .setTimestamp(),
        ] });
    },
};
