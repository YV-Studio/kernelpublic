'use strict';

const { ChannelType } = require('discord.js');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { denyUnlessPermitted } = require('../utils/permissions');
const { replyEphemeral } = require('../utils/replies');
const { auditAction } = require('../services/modLog');


function describeChannel(guild, id) {
    const channel = guild.channels.cache.get(id);
    if (!channel) return `\`${id}\` *(introuvable, supprimé ?)*`;
    return channel.type === ChannelType.GuildCategory ? `Catégorie ${channel.name}` : `#${channel.name}`;
}

function describeRole(guild, id) {
    const role = guild.roles.cache.get(id);
    return role ? `@${role.name}` : `\`${id}\` *(introuvable, supprimé ?)*`;
}

module.exports = {
    name: 'linkwhitelist',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        const save = () => saveGuildConfig(interaction.guild.id);
        const sub = interaction.options.getSubcommand();

        if (sub === 'ajouter' || sub === 'retirer') {
            const target = interaction.options.getChannel('salon');
            const listed = config.linkWhitelist.includes(target.id);
            if (sub === 'ajouter') {
                if (listed) return replyEphemeral(interaction, `**${target.name}** est déjà dans la whitelist.`);
                config.linkWhitelist.push(target.id);
                save();
                await auditAction(interaction, `Liens autorisés dans <#${target.id}>`);
                const kind = target.type === ChannelType.GuildCategory ? 'catégorie' : 'salon';
                return replyEphemeral(interaction, `Les liens sont maintenant autorisés dans la ${kind} **${target.name}**.`);
            }
            if (!listed) return replyEphemeral(interaction, `**${target.name}** n'est pas dans la whitelist.`);
            config.linkWhitelist = config.linkWhitelist.filter((id) => id !== target.id);
            save();
            await auditAction(interaction, `Liens de nouveau bloqués dans <#${target.id}>`);
            return replyEphemeral(interaction, `Le blocage des liens s'applique à nouveau dans **${target.name}**.`);
        }

        if (sub === 'role-ajouter' || sub === 'role-retirer') {
            const role = interaction.options.getRole('role');
            const listed = config.linkWhitelistRoles.includes(role.id);
            if (sub === 'role-ajouter') {
                if (listed) return replyEphemeral(interaction, `Le rôle **${role.name}** est déjà dans la whitelist.`);
                config.linkWhitelistRoles.push(role.id);
                save();
                await auditAction(interaction, `Le rôle **${role.name}** peut poster des liens partout`);
                return replyEphemeral(interaction, `Les membres avec le rôle **${role.name}** peuvent maintenant poster des liens partout.`);
            }
            if (!listed) return replyEphemeral(interaction, `Le rôle **${role.name}** n'est pas dans la whitelist.`);
            config.linkWhitelistRoles = config.linkWhitelistRoles.filter((id) => id !== role.id);
            save();
            await auditAction(interaction, `Le rôle **${role.name}** ne peut plus poster de liens partout`);
            return replyEphemeral(interaction, `Le blocage des liens s'applique à nouveau pour **${role.name}** (hors salons whitelistés).`);
        }

        // sub === 'liste'
        const channelLines = config.linkWhitelist.map((id) => describeChannel(interaction.guild, id));
        const roleLines = config.linkWhitelistRoles.map((id) => describeRole(interaction.guild, id));
        if (channelLines.length === 0 && roleLines.length === 0) return replyEphemeral(interaction, 'Aucun salon, catégorie ou rôle dans la whitelist des liens.');

        let text = '';
        if (channelLines.length) text += `**Salons et catégories :**\n${channelLines.join('\n')}\n`;
        if (roleLines.length) text += `**Rôles :**\n${roleLines.join('\n')}`;
        return replyEphemeral(interaction, text.slice(0, 2000));
    },
};
