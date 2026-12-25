'use strict';

const { EmbedBuilder } = require('discord.js');
const { time } = require('../config');
const { getEmbedColor } = require('../utils/embeds');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted } = require('../utils/permissions');
const { parseDuration } = require('../utils/text');
const { getGuildConfig } = require('../storage/guildConfig');
const { startGiveaway, endGiveaway, rerollGiveaway, listActive } = require('../services/giveaways');

const MIN_DURATION_MS = 10 * 1000;
const MAX_DURATION_MS = 90 * time.DAY;

module.exports = {
    name: 'giveaway',
    async execute(interaction) {
        if (await denyUnlessPermitted(interaction, 'ManageMessages')) return;
        const sub = interaction.options.getSubcommand();
        const { guild } = interaction;

        if (sub === 'start') {
            const durationMs = parseDuration(interaction.options.getString('duree'));
            if (!durationMs || durationMs < MIN_DURATION_MS || durationMs > MAX_DURATION_MS) {
                return replyEphemeral(interaction, 'Durée invalide. Utilise par exemple `30s`, `10m`, `2h` ou `1d` (de 10 secondes à 90 jours).');
            }
            const channel = interaction.options.getChannel('salon') || interaction.channel;
            const message = await startGiveaway({
                channel,
                durationMs,
                prize: interaction.options.getString('lot'),
                host: interaction.user,
                winnerCount: interaction.options.getInteger('gagnants') || 1,
            }).catch(() => null);
            if (!message) return replyEphemeral(interaction, `Impossible de lancer le giveaway dans ${channel} (permissions manquantes ?).`);
            return replyEphemeral(interaction, `Giveaway lancé dans ${channel} (ID du message : \`${message.id}\`).`);
        }

        if (sub === 'end') {
            const messageId = interaction.options.getString('message-id').trim();
            const ended = await endGiveaway(guild, messageId);
            return replyEphemeral(interaction, ended
                ? 'Giveaway terminé.'
                : 'Aucun giveaway actif avec cet ID. Vérifie l\'ID du message avec `k!giveaway list`.');
        }

        if (sub === 'reroll') {
            const messageId = interaction.options.getString('message-id').trim();
            const winner = rerollGiveaway(guild.id, messageId);
            if (!winner) return replyEphemeral(interaction, 'Impossible : giveaway introuvable, pas encore terminé, ou sans participant.');
            const entry = getGuildConfig(guild.id).giveaways.find((g) => g.messageId === messageId);
            const channel = guild.channels.cache.get(entry.channelId) || interaction.channel;
            await channel.send(`Nouveau tirage pour **${entry.prize}** : félicitations <@${winner}> !`).catch(() => {});
            return replyEphemeral(interaction, `Nouveau gagnant tiré : <@${winner}>.`);
        }

        // sub === 'list'
        const active = listActive(guild.id);
        if (active.length === 0) return replyEphemeral(interaction, 'Aucun giveaway actif.');
        const lines = active.map((g) =>
            `**${g.prize}** : fin <t:${Math.floor(g.endsAt / 1000)}:R>, ${g.participants.length} participant(s), ${g.winnerCount} gagnant(s)\n` +
            `Salon : <#${g.channelId}> - ID : \`${g.messageId}\``);
        return interaction.reply({
            embeds: [new EmbedBuilder().setTitle('Giveaways actifs').setDescription(lines.join('\n\n').slice(0, 4000)).setColor(getEmbedColor(getGuildConfig(guild.id), '#FF007F'))],
            flags: EPHEMERAL,
        });
    },
};
