'use strict';

const { EmbedBuilder } = require('discord.js');
const client = require('../client');
const { BOT_NAME, BOT_VERSION } = require('../config');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted, denyUnlessPro, hasPermission } = require('../utils/permissions');
const { getGuildConfig } = require('../storage/guildConfig');
const { globalData, saveGlobalData } = require('../storage/globalData');
const { generateFrequencyCode, findFrequencyByChannel, deleteWebhook } = require('../services/interserveur');

const NO_WEBHOOK_PERMISSION = 'Il me faut la permission `Gérer les webhooks` dans ce salon.';

async function createLink(interaction, channel) {
    const webhook = await channel.createWebhook({ name: 'Interserveur', avatar: client.user.displayAvatarURL() }).catch(() => null);
    if (!webhook) return null;
    return {
        guildId: interaction.guild.id,
        guildName: interaction.guild.name,
        channelId: channel.id,
        webhookId: webhook.id,
        webhookToken: webhook.token,
        linkedBy: interaction.user.id,
        linkedAt: Date.now(),
    };
}

async function generate(interaction, channel) {
    if (findFrequencyByChannel(channel.id)) {
        return replyEphemeral(interaction, 'Ce salon est déjà lié à une fréquence. Utilise `k!interserveur gerer` (action : delier) d\'abord.');
    }
    if (!channel.permissionsFor(interaction.guild.members.me).has('ManageWebhooks')) return replyEphemeral(interaction, NO_WEBHOOK_PERMISSION);

    await interaction.deferReply({ flags: EPHEMERAL });
    const entry = await createLink(interaction, channel);
    if (!entry) return interaction.editReply('Impossible de créer le webhook nécessaire dans ce salon.');

    const code = generateFrequencyCode();
    globalData.interserveurs[code] = { name: null, ownerId: interaction.user.id, locked: false, createdAt: Date.now(), channels: [entry] };
    saveGlobalData();

    return interaction.editReply({ embeds: [
        new EmbedBuilder()
            .setTitle('Interserveurs')
            .setColor(COLORS.blurple)
            .setDescription(
                `Voici la fréquence sur laquelle écoute le salon ${channel}\u00a0:\n\n\`\`\`#${code}\`\`\`\n` +
                'Afin de connecter un autre salon sur celui-là, veuillez renseigner cette fréquence à la suite de la commande `k!interserveur lier`.'
            )
            .setFooter({ text: `${BOT_NAME} v${BOT_VERSION}` })
            .setTimestamp(),
    ] });
}

async function link(interaction, channel) {
    const code = interaction.options.getString('frequence').replace(/^#/, '').trim();
    const frequency = globalData.interserveurs[code];
    if (!frequency) return replyEphemeral(interaction, 'Cette fréquence n\'existe pas.');

    const existing = findFrequencyByChannel(channel.id);
    if (existing) {
        return replyEphemeral(interaction, existing.code === code
            ? 'Ce salon est déjà lié à cette fréquence.'
            : 'Ce salon est déjà lié à une autre fréquence. Délie-le d\'abord avec `k!interserveur gerer`.');
    }
    if (frequency.locked && frequency.ownerId !== interaction.user.id && !hasPermission(interaction, 'Administrator')) {
        return replyEphemeral(interaction, 'Cette fréquence est verrouillée : son créateur n\'accepte plus de nouvelles liaisons.');
    }
    if (!channel.permissionsFor(interaction.guild.members.me).has('ManageWebhooks')) return replyEphemeral(interaction, NO_WEBHOOK_PERMISSION);

    await interaction.deferReply({ flags: EPHEMERAL });
    const entry = await createLink(interaction, channel);
    if (!entry) return interaction.editReply('Impossible de créer le webhook nécessaire dans ce salon.');

    frequency.channels.push(entry);
    saveGlobalData();
    return interaction.editReply(
        `Ce salon est maintenant lié à la fréquence \`#${code}\`${frequency.name ? ` (**${frequency.name}**)` : ''}. ` +
        `**${frequency.channels.length}** salon(s) connecté(s) au total.`
    );
}

async function manage(interaction, channel) {
    const action = interaction.options.getString('action');
    const found = findFrequencyByChannel(channel.id);
    if (!found) return replyEphemeral(interaction, 'Ce salon n\'est lié à aucune fréquence. Utilise `k!interserveur generer` ou `k!interserveur lier`.');
    const { code, frequency, entry } = found;

    if (action === 'voir') {
        const lines = frequency.channels.map((c) => `- **${c.guildName}** : <#${c.channelId}>${c.channelId === channel.id ? ' *(ici)*' : ''}`);
        return interaction.reply({ embeds: [
            new EmbedBuilder()
                .setTitle(`Fréquence #${code}${frequency.name ? ` : ${frequency.name}` : ''}`)
                .setColor(COLORS.blurple)
                .setDescription(lines.join('\n'))
                .addFields(
                    { name: 'Statut', value: frequency.locked ? 'Verrouillée' : 'Ouverte', inline: true },
                    { name: 'Salons connectés', value: `${frequency.channels.length}`, inline: true },
                )
                .setTimestamp(),
        ], flags: EPHEMERAL });
    }

    if (action === 'delier') {
        frequency.channels = frequency.channels.filter((c) => c.channelId !== channel.id);
        await deleteWebhook(entry);
        if (frequency.channels.length === 0) delete globalData.interserveurs[code];
        saveGlobalData();
        return replyEphemeral(interaction, `Ce salon a été délié de la fréquence \`#${code}\`.`);
    }

    // Actions réservées au créateur de la fréquence ou à un administrateur.
    if (frequency.ownerId !== interaction.user.id && !hasPermission(interaction, 'Administrator')) {
        return replyEphemeral(interaction, 'Seul le créateur de la fréquence (ou un administrateur) peut faire ça.');
    }

    if (action === 'renommer') {
        const value = interaction.options.getString('valeur');
        if (!value) return replyEphemeral(interaction, 'Précise un nom avec l\'option `valeur`.');
        frequency.name = value.slice(0, 50);
        saveGlobalData();
        return replyEphemeral(interaction, `Fréquence renommée en **${frequency.name}**.`);
    }
    if (action === 'verrouiller' || action === 'deverrouiller') {
        frequency.locked = action === 'verrouiller';
        saveGlobalData();
        return replyEphemeral(interaction, frequency.locked
            ? `La fréquence \`#${code}\` est verrouillée : plus personne ne peut la rejoindre.`
            : `La fréquence \`#${code}\` est déverrouillée.`);
    }

    // action === 'supprimer'
    await interaction.deferReply({ flags: EPHEMERAL });
    for (const linked of frequency.channels) await deleteWebhook(linked);
    delete globalData.interserveurs[code];
    saveGlobalData();
    return interaction.editReply(`Fréquence \`#${code}\` supprimée : tous les salons connectés ont été déliés.`);
}

module.exports = {
    name: 'interserveur',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'ManageChannels')) return;
        const sub = interaction.options.getSubcommand();

        // Générer et gérer une fréquence sont réservés au Pro ; rejoindre une fréquence existante est libre.
        if ((sub === 'generer' || sub === 'gerer') && await denyUnlessPro(interaction, getGuildConfig(interaction.guild.id))) return;

        const channel = interaction.channel;
        if (sub === 'generer') return generate(interaction, channel);
        if (sub === 'lier') return link(interaction, channel);
        return manage(interaction, channel);
    },
};
