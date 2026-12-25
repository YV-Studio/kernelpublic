'use strict';

const {
    EmbedBuilder, ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const { economy } = require('../config');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL } = require('../utils/replies');
const { truncate } = require('../utils/text');
const { addCoins } = require('../utils/coins');

const {
    NOTICE, NEW_BUTTON_ID, LIKE_PREFIX, REPLY_PREFIX, REPORT_PREFIX, REPORT_MESSAGE_PREFIX, buildConfessionRow, checkText, enqueue,
} = require('../services/confessions');

const NEW_MODAL_ID = 'modal_confession';
const REPLY_MODAL_PREFIX = 'confession_reply_modal_';

// Envoie un signalement au propriétaire du serveur (seul à pouvoir lever l'anonymat).
async function sendReportToOwner(guild, { authorId, createdAt, content, reporter, context }) {
    const owner = await guild.fetchOwner().catch(() => null);
    if (!owner) return false;
    const author = authorId ? await guild.client.users.fetch(authorId).catch(() => null) : null;

    const embed = new EmbedBuilder()
        .setTitle(`Signalement : ${context}`)
        .setColor(COLORS.danger)
        .addFields(
            { name: 'Auteur', value: author ? `${author.tag} (\`${author.id}\`)` : (authorId ? `Inconnu (\`${authorId}\`)` : 'Inconnu : cette personne a supprimé ses données') },
            { name: 'Créé le', value: createdAt ? `<t:${Math.floor(createdAt / 1000)}:F>` : 'Inconnu' },
            { name: 'Contenu', value: truncate(content || '(vide)', 1000) },
            { name: 'Signalé par', value: `${reporter.tag} (\`${reporter.id}\`)` },
            { name: 'Serveur', value: guild.name },
        )
        .setTimestamp();
    return owner.send({ embeds: [embed] }).then(() => true, () => false);
}

function reportResult(ok) {
    return ok
        ? 'Signalement envoyé au propriétaire du serveur.'
        : 'Impossible de contacter le propriétaire du serveur (messages privés fermés ou introuvable).';
}

async function handle(interaction, config, saveConfig) {
    const id = interaction.customId || '';
    const isConfessionId = id === NEW_BUTTON_ID || id === NEW_MODAL_ID || id.startsWith('confession_');
    if (!isConfessionId) return false;

    if (interaction.isButton() && id === NEW_BUTTON_ID) {
        const modal = new ModalBuilder().setCustomId(NEW_MODAL_ID).setTitle('Confession anonyme');
        modal.addComponents(new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId('texte_confession').setLabel('Ta confession (anonyme pour les membres)').setPlaceholder('Ton nom n\'est pas affiché, mais le bot garde l\'auteur en cas de signalement.').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000)
        ));
        await interaction.showModal(modal);
        return true;
    }

    if (interaction.isModalSubmit() && id === NEW_MODAL_ID) {
        const text = interaction.fields.getTextInputValue('texte_confession');
        if (!config.confessionChannelId || !interaction.guild.channels.cache.has(config.confessionChannelId)) {
            await interaction.reply({ content: 'Salon de confessions introuvable. Un administrateur doit utiliser `k!setconfession`.', flags: EPHEMERAL });
            return true;
        }
        const problem = checkText(text, config);
        if (problem) {
            await interaction.reply({ content: problem, flags: EPHEMERAL });
            return true;
        }
        const queued = enqueue(config, { kind: 'confession', authorId: interaction.user.id, text });
        if (!queued) {
            await interaction.reply({ content: 'Tu as déjà plusieurs confessions en attente de publication : patiente un peu.', flags: EPHEMERAL });
            return true;
        }
        saveConfig();
        await interaction.reply({
            content: `Confession reçue : elle sera publiée dans un délai aléatoire de ${queued.delay}, pour que personne ne devine l'auteur à l'heure de publication.\n${NOTICE}\nElle te rapportera ${economy.coinsPerConfessionLike} pièces par like reçu.`,
            flags: EPHEMERAL,
        });
        return true;
    }

    if (interaction.isButton() && id.startsWith(REPLY_PREFIX)) {
        const confId = id.slice(REPLY_PREFIX.length);
        if (!config.confessions[confId]) {
            await interaction.reply({ content: 'Cette confession n\'est plus suivie (trop ancienne).', flags: EPHEMERAL });
            return true;
        }
        const modal = new ModalBuilder().setCustomId(`${REPLY_MODAL_PREFIX}${confId}`).setTitle('Réponse anonyme');
        modal.addComponents(new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId('texte_reponse').setLabel('Ton message (anonyme pour les membres)').setPlaceholder('Ton nom n\'est pas affiché, mais le bot garde l\'auteur en cas de signalement.').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000)
        ));
        await interaction.showModal(modal);
        return true;
    }

    if (interaction.isModalSubmit() && id.startsWith(REPLY_MODAL_PREFIX)) {
        const confId = id.slice(REPLY_MODAL_PREFIX.length);
        const data = config.confessions[confId];
        if (!data || !data.threadId) {
            await interaction.reply({ content: 'Ce fil de discussion n\'est plus disponible.', flags: EPHEMERAL });
            return true;
        }
        const text = interaction.fields.getTextInputValue('texte_reponse');
        const problem = checkText(text, config);
        if (problem) {
            await interaction.reply({ content: problem, flags: EPHEMERAL });
            return true;
        }
        const queued = enqueue(config, { kind: 'reply', authorId: interaction.user.id, text, confId });
        if (!queued) {
            await interaction.reply({ content: 'Tu as déjà plusieurs messages en attente de publication : patiente un peu.', flags: EPHEMERAL });
            return true;
        }
        saveConfig();
        await interaction.reply({ content: `Message reçu : il sera publié dans le fil dans un délai aléatoire de ${queued.delay}.\n${NOTICE}`, flags: EPHEMERAL });
        return true;
    }

    if (interaction.isButton() && id.startsWith(LIKE_PREFIX)) {
        const confId = id.slice(LIKE_PREFIX.length);
        const data = config.confessions[confId];
        if (!data) {
            await interaction.reply({ content: 'Cette confession n\'est plus suivie (trop ancienne).', flags: EPHEMERAL });
            return true;
        }
        if (interaction.user.id === data.authorId) {
            await interaction.reply({ content: 'Tu ne peux pas liker ta propre confession.', flags: EPHEMERAL });
            return true;
        }

        const userId = interaction.user.id;
        const alreadyLiked = data.likes.includes(userId);
        const reward = economy.coinsPerConfessionLike;
        if (alreadyLiked) {
            data.likes = data.likes.filter((likeUserId) => likeUserId !== userId);
            if (data.authorId) addCoins(config, data.authorId, -reward); // auteur inconnu : il a supprimé ses données
        } else {
            data.likes.push(userId);
            if (data.authorId) addCoins(config, data.authorId, reward);
        }
        saveConfig();

        // Le bouton est mis à jour dans la réponse même : un seul appel, sans risque de dépasser les 3 secondes.
        await interaction.update({ components: [buildConfessionRow(confId, data.likes.length)] });
        return true;
    }

    if (interaction.isButton() && id.startsWith(REPORT_MESSAGE_PREFIX)) {
        const rest = id.slice(REPORT_MESSAGE_PREFIX.length);
        const separator = rest.lastIndexOf('_');
        const confId = rest.slice(0, separator);
        const messageId = rest.slice(separator + 1);
        const messageData = config.confessions[confId]?.anonMessages?.[messageId];
        if (!messageData) {
            await interaction.reply({ content: 'Ce message n\'est plus suivi (trop ancien).', flags: EPHEMERAL });
            return true;
        }
        await interaction.deferReply({ flags: EPHEMERAL });
        const ok = await sendReportToOwner(interaction.guild, {
            authorId: messageData.authorId, createdAt: messageData.createdAt, content: messageData.content,
            reporter: interaction.user, context: 'Message anonyme (fil de discussion)',
        });
        await interaction.editReply(reportResult(ok));
        return true;
    }

    if (interaction.isButton() && id.startsWith(REPORT_PREFIX)) {
        const confId = id.slice(REPORT_PREFIX.length);
        const data = config.confessions[confId];
        if (!data) {
            await interaction.reply({ content: 'Cette confession n\'est plus suivie (trop ancienne).', flags: EPHEMERAL });
            return true;
        }
        await interaction.deferReply({ flags: EPHEMERAL });
        const ok = await sendReportToOwner(interaction.guild, {
            authorId: data.authorId, createdAt: data.createdAt, content: data.content,
            reporter: interaction.user, context: 'Confession',
        });
        await interaction.editReply(reportResult(ok));
        return true;
    }

    return false;
}

module.exports = { handle, NEW_BUTTON_ID };
