'use strict';

// Annonce écrite sur le site et publiée par le bot. Le site n'est pas cru sur parole : tout est revérifié ici.

const { EmbedBuilder, PermissionFlagsBits: P } = require('discord.js');
const { recordAudit } = require('./modLog');

const MAX_AGE_SECONDS = 120; // une annonce ne part jamais longtemps après la demande
const LIMITS = { title: 200, text: 3000 };
const refused = (message) => ({ ok: false, message });
const isTextChannel = (channel) => Boolean(channel?.isTextBased?.() && !channel.isThread?.() && !channel.isVoiceBased?.());

// `member` : la personne qui publie, relue en direct (null = propriétaire du serveur, qui a tous les droits).
async function postAnnouncement(guild, userId, member, { value, createdAt }) {
    const { channelId, title, text, color } = value && typeof value === 'object' ? value : {};
    if (!Number.isInteger(createdAt) || Date.now() / 1000 - createdAt > MAX_AGE_SECONDS) return refused('Demande trop ancienne : rien n\'a été publié. Recommence.');
    if (typeof title !== 'string' || typeof text !== 'string' || !text.trim() || title.length > LIMITS.title || text.length > LIMITS.text) return refused('Texte vide ou trop long');
    if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return refused('Couleur invalide');

    const channel = guild.channels.cache.get(String(channelId));
    if (!isTextChannel(channel)) return refused('Salon introuvable ou pas un salon textuel');
    if (member && !channel.permissionsFor(member)?.has([P.ViewChannel, P.SendMessages])) return refused('Tu n\'as pas le droit d\'écrire dans ce salon');
    if (!channel.permissionsFor(guild.members.me)?.has([P.ViewChannel, P.SendMessages, P.EmbedLinks])) {
        return refused('Kernel doit pouvoir voir ce salon, y écrire et y intégrer des liens');
    }

    const embed = new EmbedBuilder().setDescription(text.trim()).setColor(color);
    if (title.trim()) embed.setTitle(title.trim());
    try {
        await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
    } catch (error) {
        return refused(`Discord a refusé l'annonce (code ${error.code ?? 'inconnu'})`);
    }
    await recordAudit(guild, userId, `Tableau de bord : annonce publiée dans <#${channel.id}>`).catch(() => {});
    return { ok: true, message: 'Annonce publiée' };
}

module.exports = { postAnnouncement };
