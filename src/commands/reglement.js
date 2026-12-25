'use strict';

const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPermitted, actorCanAssignRole } = require('../utils/permissions');
const { replyEphemeral } = require('../utils/replies');
const { COLORS } = require('../utils/embeds');
const { EDIT_ID, buildRulesMessage } = require('../services/rules');

const handlers = {
    // Publie le règlement (titre, texte, bouton "Accepter") dans un salon.
    async publier(interaction) {
        const { guild } = interaction;
        const channel = interaction.options.getChannel('salon') || interaction.channel;
        const { rules } = getGuildConfig(guild.id);

        const sent = await channel.send(buildRulesMessage(rules)).catch(() => null);
        if (!sent) return replyEphemeral(interaction, 'Impossible de publier le règlement : je n\'ai pas la permission d\'écrire dans ce salon.');

        rules.channelId = channel.id;
        rules.messageId = sent.id;
        saveGuildConfig(guild.id);

        const noRole = rules.roleId ? '' : ' Aucun rôle n\'est donné à l\'acceptation : choisis-en un avec `k!reglement role @rôle`.';
        return replyEphemeral(interaction, `Règlement publié dans ${channel}.${noRole} Pour changer le texte : \`k!reglement editer\`.`);
    },

    // Panneau avec un bouton qui ouvre le formulaire de modification (un formulaire ne peut s'ouvrir que depuis un bouton).
    async editer(interaction) {
        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setTitle('Modifier le règlement')
                .setDescription('Clique sur le bouton pour ouvrir le formulaire : titre, texte, phrase sous le règlement et texte du bouton. ' +
                    'Le règlement déjà publié est mis à jour automatiquement.')
                .setColor(COLORS.primary)],
            components: [new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(EDIT_ID).setLabel('Modifier le règlement').setStyle(ButtonStyle.Primary)
            )],
        });
    },

    // Rôle donné aux membres qui cliquent sur "Accepter le règlement".
    async role(interaction) {
        const { guild } = interaction;
        const { rules } = getGuildConfig(guild.id);
        const role = interaction.options.getRole('role');

        if (interaction.options.getBoolean('retirer') === true) {
            rules.roleId = null;
            saveGuildConfig(guild.id);
            return replyEphemeral(interaction, 'Plus aucun rôle n\'est donné à l\'acceptation du règlement.');
        }
        if (!role) {
            const current = rules.roleId && guild.roles.cache.get(rules.roleId);
            return replyEphemeral(interaction, current
                ? `Rôle donné à l'acceptation : **${current.name}**. Pour le changer : \`k!reglement role @rôle\`.`
                : 'Aucun rôle n\'est donné à l\'acceptation. Pour en choisir un : `k!reglement role @rôle`.');
        }
        if (!actorCanAssignRole(interaction, role)) return replyEphemeral(interaction, 'Ce rôle ne peut pas être distribué (rôle géré par une intégration, ou supérieur au tien).');
        if (!role.editable) return replyEphemeral(interaction, 'Je ne peux pas attribuer ce rôle : mon rôle doit être placé au-dessus.');

        rules.roleId = role.id;
        saveGuildConfig(guild.id);
        return replyEphemeral(interaction, `Les membres qui acceptent le règlement recevront le rôle **${role.name}**.`);
    },
};

module.exports = {
    name: 'reglement',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        return handlers[interaction.options.getSubcommand()](interaction);
    },
};
