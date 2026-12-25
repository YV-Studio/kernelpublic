'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('../utils/embeds');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessBotOwner } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');

const PRO_FEATURES = [
    'Alertes Twitch (`k!twitch`) et YouTube (`k!youtube-set`)',
    'Interserveur (`k!interserveur generer` et `gerer`)',
    'Compteurs automatiques (`k!setgoalcounter`, `k!setvoicecounter`)',
    'Anti-raid, auto-modération avancée, journal des sanctions (`k!setantiraid`, `k!keyword`, `k!modlogs`)',
    'Messages de bienvenue et d\'au revoir, niveaux (`k!setwelcome`, `k!setgoodbye`, `k!setlevelrole`, `k!rank`)',
    'Messages programmés, export de configuration, couleur des embeds (`k!schedule`, `k!config`, `k!setembedcolor`)',
];

module.exports = {
    name: 'setpro',
    async execute(interaction) {
        if (await denyUnlessBotOwner(interaction)) return;
        // Sur un serveur : ce serveur (ou celui dont on donne l'identifiant). En message privé : l'identifiant est obligatoire.
        const wanted = interaction.options.getString('serveur');
        const guild = wanted ? interaction.client.guilds.cache.get(wanted) : interaction.guild;
        if (!guild) {
            return replyEphemeral(interaction, wanted
                ? `Je ne suis sur aucun serveur d'identifiant \`${wanted.slice(0, 25)}\`. Les identifiants sont dans \`k!viewserv\`.`
                : 'En message privé, donne l\'identifiant du serveur : `k!setpro oui <identifiant>` (voir `k!viewserv`).');
        }
        const config = getGuildConfig(guild.id);
        const enable = interaction.options.getBoolean('activer');
        config.isPro = enable;
        saveGuildConfig(guild.id);

        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setTitle(enable ? 'Version Pro activée' : 'Version Pro désactivée')
                .setDescription(enable
                    ? `**${guild.name}** a maintenant accès aux fonctionnalités Pro :\n${PRO_FEATURES.map((line) => `- ${line}`).join('\n')}`
                    : `**${guild.name}** n'a plus accès aux fonctionnalités Pro.`)
                .setColor(enable ? COLORS.gold : COLORS.neutral)
                .setTimestamp()],
            flags: EPHEMERAL,
        });
    },
};
