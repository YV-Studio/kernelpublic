'use strict';

const { AttachmentBuilder } = require('discord.js');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted, denyUnlessPro } = require('../utils/permissions');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { fetchJson } = require('../services/liveAlerts');
const { exportSettings, importSettings } = require('../services/configImport');
const { auditAction } = require('../services/modLog');
const logger = require('../utils/logger');

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

// Seuls les fichiers envoyés sur Discord sont téléchargés (le bot ne va pas chercher une adresse quelconque).
const DISCORD_FILE_HOST = /(^|\.)(discordapp\.(com|net)|discord\.com)$/;

const list = (items, max) => items.slice(0, max).join(', ') + (items.length > max ? `, ... (+${items.length - max})` : '');

module.exports = {
    name: 'config',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'Administrator')) return;
        const config = getGuildConfig(interaction.guild.id);
        if (await denyUnlessPro(interaction, config)) return;

        const sub = interaction.options.getSubcommand();

        if (sub === 'exporter') {
            // Les réglages seulement : ni avertissements, ni historique, ni données de membres, ni rôles à accès total.
            const exported = { kernel: 1, server: interaction.guild.name, exportedAt: new Date().toISOString(), settings: exportSettings(config) };
            const file = new AttachmentBuilder(Buffer.from(JSON.stringify(exported, null, 2), 'utf8'), { name: `config-${interaction.guild.id}.json` });
            await auditAction(interaction, 'Configuration exportée (`k!config exporter`)');
            return interaction.reply({
                content: 'Voici les réglages du bot pour ce serveur (sans données de membres ni historique). Garde ce fichier en lieu sûr.',
                files: [file],
                flags: EPHEMERAL,
            });
        }

        const file = interaction.options.getAttachment('fichier');
        if (!file.name.toLowerCase().endsWith('.json')) return replyEphemeral(interaction, 'Le fichier doit être un .json exporté via `k!config exporter`.');
        if (file.size > MAX_IMPORT_BYTES) return replyEphemeral(interaction, 'Fichier trop volumineux (2 Mo maximum).');
        let host = '';
        try { host = new URL(file.url).hostname; } catch { /* adresse illisible : refusée juste après */ }
        if (!DISCORD_FILE_HOST.test(host)) return replyEphemeral(interaction, 'Envoie le fichier directement dans Discord.');

        await interaction.deferReply({ flags: EPHEMERAL });
        try {
            const { data, ok } = await fetchJson(file.url);
            if (!ok) throw new Error('Téléchargement impossible');
            const { applied, refused, ignored } = importSettings(data, interaction.guild, config);
            if (applied.length > 0) saveGuildConfig(interaction.guild.id);
            await auditAction(interaction, `Configuration importée : ${applied.length} réglage(s) appliqué(s), ${refused.length} refusé(s)`);

            const lines = [`Import terminé : **${applied.length}** réglage(s) appliqué(s).`];
            if (refused.length) lines.push(`**Refusés ou partiels (${refused.length})** : ${list(refused.map(({ key, reason }) => `\`${key}\` (${reason})`), 12)}`);
            if (ignored.length) lines.push(`**Ignorés** (données, historique ou droits réservés au propriétaire du serveur) : ${list(ignored.map((key) => `\`${key}\``), 12)}`);
            if (refused.some(({ reason }) => /introuvable/.test(reason))) lines.push('Des salons ou des rôles n\'existent pas sur ce serveur : refais ces réglages avec les commandes du bot.');
            return interaction.editReply(lines.join('\n').slice(0, 1900));
        } catch (error) {
            logger.warn('config', 'Import de configuration impossible', error);
            return interaction.editReply('Fichier invalide ou corrompu. Vérifie que c\'est bien un export généré par `k!config exporter`.');
        }
    },
};
