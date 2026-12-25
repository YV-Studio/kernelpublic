'use strict';

const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted, denyUnlessPro } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { auditAction } = require('../services/modLog');
const tickets = require('../services/tickets');

// k!ticket config | panneau | fermer | ajouter | retirer
module.exports = {
    name: 'ticket',
    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        const config = getGuildConfig(interaction.guild.id);

        if (sub === 'config' || sub === 'panneau') {
            if (await denyUnlessPermitted(interaction, 'Administrator')) return;
            if (await denyUnlessPro(interaction, config)) return;
            return sub === 'config' ? showOrSetConfig(interaction, config) : postPanel(interaction, config);
        }

        // fermer, ajouter, retirer : dans un salon de ticket
        tickets.pruneOpen(interaction.guild, config);
        const channel = interaction.channel;
        const ticket = config.tickets.open[channel?.id];
        if (!ticket) return replyEphemeral(interaction, 'Cette commande se fait dans un salon de ticket.');

        if (sub === 'fermer') {
            if (!tickets.canClose(interaction.member, config, ticket)) return replyEphemeral(interaction, 'Seul le créateur du ticket ou le staff peut le fermer.');
            const result = await tickets.closeTicket(channel, interaction.user, config);
            if (!result) return replyEphemeral(interaction, 'Ce ticket est déjà en cours de fermeture.');
            return null;
        }

        if (!tickets.isTicketStaff(interaction.member, config)) return replyEphemeral(interaction, 'Réservé au staff des tickets.');
        const member = interaction.options.getMember('membre');
        if (!member) return replyEphemeral(interaction, 'Membre introuvable sur ce serveur.');

        if (sub === 'ajouter') {
            await channel.permissionOverwrites.edit(member.id, Object.fromEntries(tickets.TICKET_ALLOW.map((flag) => [flagName(flag), true])));
            return interaction.reply({ content: `${member} a été ajouté au ticket.`, allowedMentions: { users: [member.id] } });
        }
        // retirer
        if (member.id === ticket.userId) return replyEphemeral(interaction, 'Impossible de retirer le créateur du ticket : ferme le ticket à la place.');
        if (tickets.isTicketStaff(member, config)) return replyEphemeral(interaction, 'Ce membre fait partie du staff : il garde l\'accès.');
        await channel.permissionOverwrites.delete(member.id);
        return interaction.reply({ content: `${member} a été retiré du ticket.`, allowedMentions: { users: [] } });
    },
};

const FLAG_NAMES = new Map(Object.entries(PermissionFlagsBits).map(([name, value]) => [value, name]));
const flagName = (flag) => FLAG_NAMES.get(flag);

async function showOrSetConfig(interaction, config) {
    const { options, guild } = interaction;
    const category = options.getChannel('categorie');
    const role = options.getRole('role');
    const journal = options.getChannel('journal');
    const maximum = options.getInteger('maximum');
    const t = config.tickets;

    const changes = [];
    if (category) { t.categoryId = category.id; changes.push('catégorie'); }
    if (role) {
        if (role.id === guild.id || role.managed) return replyEphemeral(interaction, 'Choisis un vrai rôle de staff (ni @everyone, ni un rôle de bot).');
        t.staffRoleId = role.id;
        changes.push('rôle du staff');
    }
    if (journal) { t.logChannelId = journal.id; changes.push('journal'); }
    if (maximum) { t.maxPerUser = maximum; changes.push('maximum par membre'); }
    if (changes.length) {
        saveGuildConfig(guild.id);
        await auditAction(interaction, `Tickets : ${changes.join(', ')} modifié(s)`);
    }

    const ready = Boolean(tickets.staffRoleOf(guild, config));
    return interaction.reply({
        embeds: [new EmbedBuilder()
            .setTitle('Tickets')
            .setColor(COLORS.primary)
            .setDescription([
                `**Rôle du staff :** ${t.staffRoleId ? `<@&${t.staffRoleId}>` : 'non réglé (obligatoire)'}`,
                `**Catégorie :** ${t.categoryId ? `<#${t.categoryId}>` : 'aucune (les salons sont créés à la racine)'}`,
                `**Journal (transcriptions) :** ${t.logChannelId ? `<#${t.logChannelId}>` : 'aucun : rien n\'est enregistré'}`,
                `**Tickets ouverts par membre :** ${t.maxPerUser}`,
                `**Tickets ouverts :** ${Object.keys(t.open).length}`,
                '',
                ready ? 'Publie le bouton avec `k!ticket panneau`.' : 'Règle d\'abord le rôle du staff : `k!ticket config role:@Staff`.',
            ].join('\n'))],
        flags: EPHEMERAL,
        allowedMentions: { parse: [] },
    });
}

async function postPanel(interaction, config) {
    if (!tickets.staffRoleOf(interaction.guild, config)) return replyEphemeral(interaction, 'Règle d\'abord le rôle du staff : `k!ticket config role:@Staff`.');
    const channel = interaction.options.getChannel('salon') || interaction.channel;
    if (!channel?.isTextBased()) return replyEphemeral(interaction, 'Choisis un salon textuel.');
    const sent = await channel.send(tickets.buildPanel()).catch(() => null);
    if (!sent) return replyEphemeral(interaction, 'Je n\'ai pas pu écrire dans ce salon : vérifie mes permissions.');
    return replyEphemeral(interaction, `Panneau publié dans ${channel}.`);
}
