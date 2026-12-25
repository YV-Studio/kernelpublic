'use strict';

const { EmbedBuilder } = require('discord.js');
const { getEmbedColor } = require('../utils/embeds');
const { applyTemplate } = require('../utils/text');

const DEFAULT_WELCOME = 'Bienvenue {user} sur **{server}** ! Tu es notre {membercount}e membre.';
const DEFAULT_GOODBYE = 'Au revoir {user}, on espère te revoir sur **{server}** ! Nous sommes maintenant {membercount} membres.';

function buildWelcomeEmbed(guild, user, config, template) {
    const text = applyTemplate(template || DEFAULT_WELCOME, {
        user: user.toString(),
        server: guild.name,
        membercount: guild.memberCount,
    });
    return new EmbedBuilder()
        .setAuthor({ name: `Bienvenue sur ${guild.name} !` })
        .setThumbnail(user.displayAvatarURL())
        .setDescription(text)
        .setColor(getEmbedColor(config))
        .setFooter({ text: `Membre n°${guild.memberCount}` })
        .setTimestamp();
}

function buildGoodbyeEmbed(guild, user, config, template) {
    const text = applyTemplate(template || DEFAULT_GOODBYE, {
        user: `**${user.username}**`,
        username: user.username,
        server: guild.name,
        membercount: guild.memberCount,
    });
    return new EmbedBuilder()
        .setAuthor({ name: `Au revoir depuis ${guild.name}`, iconURL: guild.iconURL() || undefined })
        .setThumbnail(user.displayAvatarURL())
        .setDescription(text)
        .setColor(getEmbedColor(config))
        .setFooter({ text: `Membres restants : ${guild.memberCount}` })
        .setTimestamp();
}

module.exports = { buildWelcomeEmbed, buildGoodbyeEmbed };
