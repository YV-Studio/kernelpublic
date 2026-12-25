'use strict';

const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { truncate } = require('../utils/text');
const { replyEphemeral, EPHEMERAL } = require('../utils/replies');
const { getBridge } = require('../services/bridge');
const logger = require('../utils/logger');

const COOLDOWN_MS = 20_000;
const lastCode = new Map();

// k!dashboard : code de connexion au tableau de bord web (valable 5 minutes, une seule fois, un seul code actif par personne).
// Le code part en message privé (sur un serveur, la réponse est envoyée en privé aussi).
module.exports = {
    name: 'dashboard',
    async execute(interaction) {
        const bridge = getBridge();
        if (!bridge) return replyEphemeral(interaction, 'Le tableau de bord web n\'est pas relié à ce bot (le propriétaire doit renseigner `DASHBOARD_API_URL` et `DASHBOARD_API_SECRET`).');

        const wait = COOLDOWN_MS - (Date.now() - (lastCode.get(interaction.user.id) || 0));
        if (wait > 0) return replyEphemeral(interaction, `Patiente ${Math.ceil(wait / 1000)} secondes avant de demander un nouveau code.`);
        lastCode.set(interaction.user.id, Date.now());
        if (lastCode.size > 500) for (const [userId, at] of lastCode) if (Date.now() - at > COOLDOWN_MS) lastCode.delete(userId);

        let login;
        try {
            login = await bridge.prepareLogin(interaction.user);
        } catch (error) {
            logger.warn('dashboard', 'Code de connexion impossible', error);
            lastCode.delete(interaction.user.id);
            return replyEphemeral(interaction, 'Je n\'arrive pas à joindre le site du tableau de bord pour le moment. Réessaie dans une minute.');
        }
        // Ce que le bot voit pour toi : sert aussi de diagnostic quand le site affiche « Aucun serveur disponible ».
        const servers = login.guilds.length
            ? login.guilds.slice(0, 10).map((name) => `- ${name}`).join('\n') + (login.guilds.length > 10 ? `\n... et ${login.guilds.length - 10} autre(s)` : '')
            : 'Aucun serveur à administrer. Tu peux ouvrir « Mes vocaux » pour contrôler ton vocal temporaire quand tu y es connecté.';
        const embed = new EmbedBuilder()
            .setTitle('Ton code de connexion')
            .setColor(COLORS.primary)
            .setDescription(`# \`${login.code}\`\n**Sur téléphone ou pour aller vite :** touche le bouton **Ouvrir le tableau de bord** ci-dessous, tu es connecté en un clic.\n**Sinon :** tape ce code sur le site.\n\nLe code et le lien valent **5 minutes** et ne servent **qu'une seule fois**.\n**Ne les donne à personne** : ils ouvrent ton accès au tableau de bord.`)
            .addFields({ name: 'Serveurs que tu pourras gérer', value: truncate(servers, 1024) })
            .setTimestamp();
        if (login.pushError) {
            embed.addFields({ name: 'Attention', value: `Je n'ai pas pu envoyer tes serveurs au site : ${login.pushError.slice(0, 300)}\nJe réessaie toutes les 5 minutes ; tu peux te connecter, mais la liste restera vide tant que ça échoue.` });
        }
        const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Ouvrir le tableau de bord').setURL(login.link));
        const codeOnly = `Ton code de connexion : \`${login.code}\`. Saisis-le sur le tableau de bord dans les 5 minutes. Il ne sert qu’une fois. Garde-le privé.`;
        return interaction.reply({ embeds: [embed], components: [row], flags: EPHEMERAL }, codeOnly);
    },
};
