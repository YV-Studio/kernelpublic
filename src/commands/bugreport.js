'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { getGuildConfig } = require('../storage/guildConfig');
const { getPrefix } = require('../prefix/prefixes');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { OWNER_ID } = require('../config');

const COOLDOWN_MS = 60 * 1000;
const lastReport = new Map(); // userId -> timestamp

function buildReportEmbed(interaction, description, command, withAuthorId) {
    const embed = new EmbedBuilder()
        .setTitle('Nouveau bug report')
        .setColor(COLORS.danger)
        .setAuthor({ name: interaction.user.tag, iconURL: interaction.user.displayAvatarURL() })
        .addFields(
            { name: 'Description', value: description },
            { name: 'Commande concernée', value: command, inline: true },
            { name: 'Date', value: `<t:${Math.floor(Date.now() / 1000)}:F>`, inline: true },
        )
        .setFooter({ text: interaction.guild ? `Serveur : ${interaction.guild.name}` : 'Envoyé en message privé au bot' })
        .setTimestamp();
    if (withAuthorId) embed.addFields({ name: 'Auteur', value: `${interaction.user} (\`${interaction.user.id}\`)`, inline: true });
    return embed;
}

module.exports = {
    name: 'bugreport',
    async execute(interaction) {
        const wait = COOLDOWN_MS - (Date.now() - (lastReport.get(interaction.user.id) || 0));
        if (wait > 0) return replyEphemeral(interaction, `Merci de patienter ${Math.ceil(wait / 1000)} secondes avant un nouveau rapport.`);
        lastReport.set(interaction.user.id, Date.now());
        if (lastReport.size > 500) for (const [userId, at] of lastReport) if (Date.now() - at > COOLDOWN_MS) lastReport.delete(userId);

        const description = interaction.options.getString('description');
        const command = interaction.options.getString('commande') || 'Non précisée';

        // En message privé : pas de serveur, le rapport va au propriétaire du bot.
        if (!interaction.guild) {
            const owner = OWNER_ID ? await interaction.client.users.fetch(OWNER_ID).catch(() => null) : null;
            const delivered = owner ? await owner.send({ embeds: [buildReportEmbed(interaction, description, command, true)] }).then(() => true, () => false) : false;
            return replyEphemeral(interaction, delivered ? 'Merci ! Ton rapport a été transmis au propriétaire du bot.' : 'Je n\'ai pas pu transmettre ton rapport (propriétaire du bot injoignable). Réessaie depuis un serveur.');
        }

        const config = getGuildConfig(interaction.guild.id);
        const embed = buildReportEmbed(interaction, description, command, true);

        // 1. Le salon dédié (k!setbugreport).
        let destination = null;
        const bugChannel = config.bugReportChannelId && interaction.guild.channels.cache.get(config.bugReportChannelId);
        if (bugChannel && await bugChannel.send({ embeds: [embed] }).then(() => true, () => false)) destination = 'les administrateurs (salon des bug reports)';

        // 2. Sans salon dédié (ou salon inutilisable) : UN seul message privé, au propriétaire du serveur.
        //    Avant : des messages privés à plusieurs administrateurs pris au hasard dans le cache.
        if (!destination) {
            const owner = await interaction.guild.fetchOwner().catch(() => null);
            const withHint = EmbedBuilder.from(embed).setFooter({ text: `Serveur : ${interaction.guild.name} - utilise ${getPrefix(interaction.guild.id)}setbugreport pour configurer un salon dédié.` });
            if (owner && await owner.send({ embeds: [withHint] }).then(() => true, () => false)) destination = 'le propriétaire du serveur';
        }

        // La réponse dit la vérité : plus de "transmis" quand rien n'est parti.
        if (!destination) {
            return replyEphemeral(interaction, `Je n'ai pas pu transmettre ton rapport : aucun salon de bug reports n'est configuré et le propriétaire du serveur n'accepte pas mes messages privés. Préviens un administrateur (\`${getPrefix(interaction.guild.id)}setbugreport\`).`);
        }
        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setTitle('Bug report envoyé')
                .setDescription(`Merci ${interaction.user} ! Ton rapport a été transmis à ${destination}.\n\n**Résumé :**\n> ${description}`)
                .setColor(COLORS.success)
                .setTimestamp()],
            flags: EPHEMERAL,
        });
    },
};
