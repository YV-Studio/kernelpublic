'use strict';

const { EmbedBuilder, ChannelType } = require('discord.js');
const client = require('../client');
const { COLORS, getEmbedColor } = require('../utils/embeds');
const { EPHEMERAL, replyEphemeral } = require('../utils/replies');
const { denyUnlessPermitted, actorOutranks, botOutranks } = require('../utils/permissions');
const { stripLegacyLockPrefix } = require('../utils/text');
const { describeError } = require('../utils/errorCodes');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { limits } = require('../config');
const { sendLog, recordCase, findCase, formatModerator, markBotAction, auditAction } = require('../services/modLog');
const { activeWarnings, applyEscalation, describeStep } = require('../services/escalation');
const { askConfirmation } = require('../interactions/confirm');

const DEFAULT_REASON = 'Aucune raison précisée';

// Permission requise pour chaque sous-commande.
const REQUIRED_PERMISSION = {
    ban: 'BanMembers', unban: 'BanMembers', kick: 'KickMembers',
    mute: 'ModerateMembers', unmute: 'ModerateMembers', warn: 'ModerateMembers',
    warnings: 'ModerateMembers', sanctions: 'ModerateMembers', cas: 'ModerateMembers', clearwarnings: 'Administrator',
    muteall: 'MuteMembers', unmuteall: 'MuteMembers',
    clear: 'ManageMessages', lock: 'ManageChannels', unlock: 'ManageChannels',
    lockall: 'Administrator', unlockall: 'Administrator',
};

// Seuls les salons de serveur classiques ont des permissions propres (pas les fils de discussion).
const isLockable = (channel) => Boolean(channel?.permissionOverwrites);
const NOT_LOCKABLE = 'Ce type de salon ne peut pas être verrouillé ici (fil de discussion ?).';

function sendMessagesState(channel, everyoneId) {
    const overwrite = channel.permissionOverwrites.cache.get(everyoneId);
    if (overwrite?.allow.has('SendMessages')) return true;
    if (overwrite?.deny.has('SendMessages')) return false;
    return null;
}

// Vérifie qu'une sanction peut viser ce membre : pas soi-même, pas le bot, et hiérarchie des rôles
// respectée à la fois par le modérateur (sinon un modérateur pourrait sanctionner son supérieur) et par le bot.
// Retourne un message d'erreur, ou null si la sanction est possible.
function checkTarget(interaction, user, member) {
    if (user.id === interaction.user.id) return 'Tu ne peux pas te sanctionner toi-même.';
    if (user.id === client.user.id) return 'Je ne peux pas me sanctionner moi-même.';
    if (!member) return null;
    if (!actorOutranks(interaction, member)) return 'Tu ne peux pas sanctionner ce membre (rôle supérieur ou égal au tien).';
    if (!botOutranks(interaction.guild, member)) return 'Je ne peux pas sanctionner ce membre (rôle supérieur ou égal au mien).';
    return null;
}

async function fetchMember(interaction, userId) {
    return interaction.guild.members.fetch(userId).catch(() => null);
}

// Séquence commune des sanctions : message privé, action, enregistrement du cas, log, réponse.
// Le message privé part AVANT l'action (après un ban ou un kick, Discord ne laisse plus écrire au membre) mais il est
// SUPPRIMÉ si l'action échoue : le membre ne reçoit jamais l'annonce d'une sanction qui n'a pas eu lieu.
async function applySanction(interaction, { type, user, member, reason, label, logLabel, color, dm, fields = [], perform, onCase }) {
    await interaction.deferReply();
    const sentDm = member ? await member.send(dm).catch(() => null) : null;

    if (['ban', 'kick', 'mute'].includes(type)) markBotAction(interaction.guild.id, type, user.id);
    try {
        await perform();
    } catch {
        await sentDm?.delete().catch(() => {});
        return interaction.editReply(`Impossible de ${label.toLowerCase()} ce membre.`);
    }

    const caseNumber = recordCase(interaction.guild.id, { type, userId: user.id, moderatorId: interaction.user.id, reason });
    onCase?.(caseNumber);
    await sendLog(interaction.guild, new EmbedBuilder()
        .setColor(color)
        .setAuthor({ name: `${logLabel} - Cas #${caseNumber}` })
        .addFields(
            { name: 'Membre', value: `${user} (${user.tag})`, inline: true },
            ...fields,
            { name: 'Raison', value: reason },
            { name: 'Modérateur', value: `${interaction.user} (${interaction.user.tag})`, inline: true },
        )
        .setTimestamp());

    return interaction.editReply({ embeds: [
        new EmbedBuilder()
            .setTitle(label)
            .addFields(
                { name: 'Membre', value: `${user}`, inline: true },
                ...fields,
                { name: 'Raison', value: reason },
                { name: 'Cas', value: `#${caseNumber}`, inline: true },
                ...(member && !sentDm ? [{ name: 'Message privé', value: 'Non délivré (messages privés fermés).', inline: true }] : []),
            )
            .setColor(color)
            .setTimestamp(),
    ] });
}

const handlers = {
    async ban(interaction) {
        const user = interaction.options.getUser('membre');
        const member = await fetchMember(interaction, user.id);
        const reason = interaction.options.getString('raison') || DEFAULT_REASON;
        const problem = checkTarget(interaction, user, member);
        if (problem) return replyEphemeral(interaction, problem);

        return applySanction(interaction, {
            type: 'ban', user, member, reason, label: 'Membre banni', logLabel: 'Ban', color: '#FF0000',
            dm: `Tu as été **banni** de **${interaction.guild.name}**.\n**Raison :** ${reason}\n**Modérateur :** ${interaction.user.tag}`,
            perform: () => interaction.guild.members.ban(user, { reason: `${interaction.user.tag} : ${reason}` }),
        });
    },

    async unban(interaction) {
        const userId = interaction.options.getString('userid').trim();
        markBotAction(interaction.guild.id, 'unban', userId);
        const unbanned = await interaction.guild.members.unban(userId, `Par ${interaction.user.tag}`).catch(() => null);
        if (!unbanned) return replyEphemeral(interaction, 'ID invalide ou utilisateur non banni.');

        recordCase(interaction.guild.id, { type: 'unban', userId: unbanned.id, moderatorId: interaction.user.id, reason: 'Débannissement' });
        await sendLog(interaction.guild, new EmbedBuilder()
            .setColor(COLORS.success)
            .setAuthor({ name: 'Unban' })
            .addFields(
                { name: 'Utilisateur', value: `${unbanned.tag} (${userId})`, inline: true },
                { name: 'Modérateur', value: interaction.user.tag, inline: true },
            )
            .setTimestamp());
        return replyEphemeral(interaction, `Utilisateur \`${unbanned.tag}\` débanni.`);
    },

    async kick(interaction) {
        const user = interaction.options.getUser('membre');
        const member = await fetchMember(interaction, user.id);
        if (!member) return replyEphemeral(interaction, 'Membre introuvable sur ce serveur.');
        const reason = interaction.options.getString('raison') || DEFAULT_REASON;
        const problem = checkTarget(interaction, user, member);
        if (problem) return replyEphemeral(interaction, problem);

        return applySanction(interaction, {
            type: 'kick', user, member, reason, label: 'Membre expulsé', logLabel: 'Kick', color: '#FF6600',
            dm: `Tu as été **expulsé** de **${interaction.guild.name}**.\n**Raison :** ${reason}\n**Modérateur :** ${interaction.user.tag}`,
            perform: () => member.kick(`${interaction.user.tag} : ${reason}`),
        });
    },

    async mute(interaction) {
        const user = interaction.options.getUser('membre');
        const member = await fetchMember(interaction, user.id);
        if (!member) return replyEphemeral(interaction, 'Membre introuvable sur ce serveur.');
        const minutes = interaction.options.getInteger('minutes');
        const reason = interaction.options.getString('raison') || DEFAULT_REASON;
        const problem = checkTarget(interaction, user, member);
        if (problem) return replyEphemeral(interaction, problem);
        if (!member.moderatable) return replyEphemeral(interaction, 'Je ne peux pas mettre ce membre en timeout (vérifie la hiérarchie des rôles).');

        return applySanction(interaction, {
            type: 'mute', user, member, reason, label: 'Membre mis en timeout', logLabel: 'Mute', color: '#FFA500',
            fields: [{ name: 'Durée', value: `${minutes} min`, inline: true }],
            dm: `Tu as été **mis en timeout** sur **${interaction.guild.name}**.\n**Durée :** ${minutes} min\n**Raison :** ${reason}\n**Modérateur :** ${interaction.user.tag}`,
            perform: () => member.timeout(minutes * 60 * 1000, `${interaction.user.tag} : ${reason}`),
        });
    },

    async unmute(interaction) {
        const user = interaction.options.getUser('membre');
        const member = await fetchMember(interaction, user.id);
        if (!member) return replyEphemeral(interaction, 'Membre introuvable sur ce serveur.');
        if (!actorOutranks(interaction, member)) return replyEphemeral(interaction, 'Tu ne peux pas agir sur ce membre (rôle supérieur ou égal au tien).');

        markBotAction(interaction.guild.id, 'unmute', user.id);
        try {
            await member.timeout(null, `Par ${interaction.user.tag}`);
        } catch {
            return replyEphemeral(interaction, 'Impossible de retirer le timeout.');
        }
        recordCase(interaction.guild.id, { type: 'unmute', userId: user.id, moderatorId: interaction.user.id, reason: 'Fin de timeout anticipée' });
        await sendLog(interaction.guild, new EmbedBuilder()
            .setColor(COLORS.success)
            .setDescription(`**Unmute** | ${user.tag} par ${interaction.user.tag}`)
            .setTimestamp());
        return replyEphemeral(interaction, `Timeout retiré pour ${user}.`);
    },

    muteall: (interaction) => setVoiceMute(interaction, true),
    unmuteall: (interaction) => setVoiceMute(interaction, false),

    async warn(interaction) {
        const user = interaction.options.getUser('membre');
        const member = await fetchMember(interaction, user.id);
        const reason = interaction.options.getString('raison');
        const problem = checkTarget(interaction, user, member);
        if (problem) return replyEphemeral(interaction, problem);

        const config = getGuildConfig(interaction.guild.id);
        config.warnings[user.id] = config.warnings[user.id] || [];
        const warning = {
            reason,
            date: new Date().toLocaleDateString('fr-FR'),
            moderator: interaction.user.tag,
            timestamp: Date.now(),
        };
        config.warnings[user.id].push(warning);
        const total = activeWarnings(config, user.id).length;
        saveGuildConfig(interaction.guild.id);

        const reply = await applySanction(interaction, {
            type: 'warn', user, member, reason, label: 'Avertissement émis', logLabel: 'Warn', color: '#FFA500',
            fields: [{ name: 'Total warns', value: `${total}`, inline: true }],
            dm: `Tu as reçu un **avertissement** sur **${interaction.guild.name}**.\n**Raison :** ${reason}\n**Modérateur :** ${interaction.user.tag}\n**Total d'avertissements :** ${total}`,
            perform: async () => {},
            onCase: (caseNumber) => { warning.case = caseNumber; saveGuildConfig(interaction.guild.id); },
        });

        // Sanctions graduées : le palier atteint s'applique tout de suite (k!escalade pour les régler).
        const escalation = await applyEscalation(interaction.guild, user, member, config, total);
        if (escalation) {
            await interaction.followUp(escalation.applied
                ? { content: `Palier atteint (${describeStep(escalation.step)}) : sanction appliquée automatiquement, cas #${escalation.caseNumber}.` }
                : { content: `Palier atteint (${describeStep(escalation.step)}) mais je n'ai pas pu l'appliquer (hiérarchie des rôles ou permissions).` }).catch(() => {});
        }
        return reply;
    },

    async warnings(interaction) {
        const user = interaction.options.getUser('membre');
        const warns = getGuildConfig(interaction.guild.id).warnings[user.id];
        if (!warns || warns.length === 0) return replyEphemeral(interaction, `${user} n'a aucun avertissement.`);
        const active = activeWarnings(getGuildConfig(interaction.guild.id), user.id);
        const activeIds = new Set(active);

        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setTitle(`Avertissements de ${user.username}`)
                .setThumbnail(user.displayAvatarURL())
                .setDescription(warns.map((w, i) => `**${i + 1}.** ${w.reason}${activeIds.has(w) ? '' : ' *(expiré)*'}\n> *${w.date}*${w.case ? ` - cas #${w.case}` : ''} - par **${w.moderator}**`).join('\n\n').slice(0, 4000))
                .setFooter({ text: `${active.length} actif(s) sur ${warns.length} avertissement(s)` })
                .setColor('#FFA500')
                .setTimestamp()],
            flags: EPHEMERAL,
        });
    },

    async clearwarnings(interaction) {
        const user = interaction.options.getUser('membre');
        const config = getGuildConfig(interaction.guild.id);
        const count = config.warnings[user.id]?.length || 0;
        delete config.warnings[user.id];
        saveGuildConfig(interaction.guild.id);
        if (count > 0) await auditAction(interaction, `${count} avertissement(s) de <@${user.id}> effacé(s)`);
        return replyEphemeral(interaction, `**${count}** avertissement(s) de ${user} effacé(s).`);
    },

    async sanctions(interaction) {
        const user = interaction.options.getUser('membre');
        const config = getGuildConfig(interaction.guild.id);
        const logs = config.modLogs.filter((log) => log.userId === user.id).slice(0, 25);
        if (logs.length === 0) return replyEphemeral(interaction, `Aucune sanction enregistrée pour ${user}.`);

        const embed = new EmbedBuilder()
            .setAuthor({ name: `${user.tag} - Sanctions`, iconURL: user.displayAvatarURL() })
            .setColor(getEmbedColor(config))
            .setTimestamp();
        for (const log of logs) {
            embed.addFields({
                name: `${log.case ? `#${log.case} ` : ''}${log.type.toUpperCase()} - <t:${Math.floor(log.timestamp / 1000)}:d>`,
                value: `**Raison :** ${log.reason}\n**Modérateur :** ${formatModerator(log.moderatorId)}`,
            });
        }
        embed.setFooter({ text: `${logs.length} sanction(s) - 25 maximum affichées` });
        return interaction.reply({ embeds: [embed], flags: EPHEMERAL });
    },

    async cas(interaction) {
        const number = interaction.options.getInteger('numero');
        const found = findCase(interaction.guild.id, number);
        if (!found) return replyEphemeral(interaction, `Cas #${number} introuvable (l'historique garde les ${limits.modLogs} derniers cas).`);
        const config = getGuildConfig(interaction.guild.id);
        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setAuthor({ name: `Cas #${found.case} - ${found.type.toUpperCase()}` })
                .setColor(getEmbedColor(config))
                .addFields(
                    { name: 'Membre', value: `<@${found.userId}> (\`${found.userId}\`)`, inline: true },
                    { name: 'Modérateur', value: formatModerator(found.moderatorId), inline: true },
                    { name: 'Date', value: `<t:${Math.floor(found.timestamp / 1000)}:F>`, inline: true },
                    { name: 'Raison', value: found.reason },
                )
                .setTimestamp(found.timestamp)],
            flags: EPHEMERAL,
        });
    },

    async clear(interaction) {
        const amount = interaction.options.getInteger('nombre') || 100;
        const user = interaction.options.getUser('membre');
        await interaction.deferReply({ flags: EPHEMERAL });
        // Le message qui contient la commande est supprimé d'abord : il ne compte pas dans le nombre demandé.
        await interaction.deleteInvocation();
        try {
            const fetched = await interaction.channel.messages.fetch({ limit: amount });
            const toDelete = user ? fetched.filter((message) => message.author.id === user.id) : fetched;
            // Le second argument ignore automatiquement les messages de plus de 14 jours (limite de Discord).
            const deleted = await interaction.channel.bulkDelete(toDelete, true);
            await auditAction(interaction, `${deleted.size} message(s) supprimé(s) dans <#${interaction.channel.id}>${user ? ` (de ${user.tag})` : ''}`);
            return interaction.editReply(`**${deleted.size}** message(s) supprimé(s)${user ? ` de ${user.tag}` : ''}.`);
        } catch (error) {
            return interaction.editReply(`${describeError(error)} Les messages n'ont pas été supprimés.`);
        }
    },

    async lock(interaction) {
        const { channel, guild } = interaction;
        if (!isLockable(channel)) return replyEphemeral(interaction, NOT_LOCKABLE);
        const config = getGuildConfig(guild.id);
        const everyone = guild.roles.everyone;

        // Si le salon est déjà verrouillé, on ne ré-enregistre rien : l'état d'origine doit rester celui d'avant le premier verrouillage.
        if (config.lockedChannels[channel.id]) return replyEphemeral(interaction, 'Ce salon est déjà verrouillé. Utilise `k!unlock`.');
        const previous = sendMessagesState(channel, everyone.id);
        if (previous === false) return replyEphemeral(interaction, 'L\'envoi de messages est déjà interdit dans ce salon par ses permissions.');

        await interaction.deferReply();
        try {
            await channel.permissionOverwrites.edit(everyone, { SendMessages: false });
        } catch {
            return interaction.editReply('Impossible de verrouiller ce salon (permissions manquantes ?).');
        }
        config.lockedChannels[channel.id] = { lockedAt: Date.now(), lockedBy: interaction.user.id, previousSendMessages: previous };
        saveGuildConfig(guild.id);
        return interaction.editReply(`Salon **verrouillé** par ${interaction.user}. Les membres ne peuvent plus envoyer de messages.`);
    },

    async unlock(interaction) {
        const { channel, guild } = interaction;
        if (!isLockable(channel)) return replyEphemeral(interaction, NOT_LOCKABLE);
        const config = getGuildConfig(guild.id);

        // Un salon que le bot n'a pas verrouillé (annonces, règlement...) peut être en lecture seule volontairement :
        // le "déverrouiller" supprimerait cette règle. Seuls !lock et l'anti-raid laissent une trace à restaurer.
        const manual = config.lockedChannels[channel.id];
        const byRaid = Boolean(config.raidLock) && Object.hasOwn(config.raidLock.channels, channel.id);
        if (!manual && !byRaid) {
            return replyEphemeral(interaction, 'Ce salon n\'a pas été verrouillé par le bot (`k!lock` ou anti-raid) : je ne modifie pas ses permissions.');
        }
        const previous = manual ? (manual.previousSendMessages ?? null) : config.raidLock.channels[channel.id];

        await interaction.deferReply();
        try {
            await channel.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: previous });
        } catch {
            return interaction.editReply('Impossible de déverrouiller ce salon (permissions manquantes ?).');
        }
        delete config.lockedChannels[channel.id];
        if (byRaid) delete config.raidLock.channels[channel.id];
        saveGuildConfig(guild.id);

        // Salons renommés par d'anciennes versions du bot.
        const cleaned = stripLegacyLockPrefix(channel.name);
        if (cleaned !== channel.name) await channel.setName(cleaned).catch(() => {});
        return interaction.editReply(`Salon **déverrouillé** par ${interaction.user}.`);
    },

    lockall: (interaction) => askConfirmation(interaction, {
        title: 'Verrouiller TOUS les salons textuels ?',
        description: 'Plus personne (sauf ceux qui ont une permission explicite) ne pourra écrire nulle part. `k!unlockall` rouvre les salons verrouillés par le bot.',
        run: () => runLockAll(interaction),
    }),

    async unlockall(interaction) {
        const { guild } = interaction;
        const config = getGuildConfig(guild.id);
        await interaction.deferReply();

        // Seuls les salons verrouillés par le bot sont rouverts : un salon volontairement en lecture seule
        // (annonces, règlement...) n'est jamais modifié.
        let unlocked = 0;
        let failed = 0;
        for (const [channelId, state] of Object.entries(config.lockedChannels)) {
            const channel = guild.channels.cache.get(channelId);
            if (!channel) {
                delete config.lockedChannels[channelId];
                continue;
            }
            try {
                await channel.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: state.previousSendMessages ?? null });
                delete config.lockedChannels[channelId];
                unlocked++;
            } catch {
                failed++;
            }
        }
        saveGuildConfig(guild.id);

        return interaction.editReply({ embeds: [
            new EmbedBuilder()
                .setTitle('Déverrouillage global terminé')
                .setDescription(
                    `**${unlocked}** salon(s) déverrouillé(s).\n` +
                    (failed > 0 ? `**${failed}** échoué(s) (permissions manquantes).\n` : '') +
                    (unlocked === 0 && failed === 0 ? 'Aucun salon n\'avait été verrouillé par le bot.' : '')
                )
                .setColor(COLORS.success)
                .setFooter({ text: `Par ${interaction.user.tag}` })
                .setTimestamp(),
        ] });
    },
};

// Verrouille tous les salons textuels (après confirmation). L'état de chaque salon est enregistré au fur et à
// mesure : si le bot s'arrête en cours de route, !unlockall sait restaurer ceux déjà verrouillés.
async function runLockAll(interaction) {
    const { guild } = interaction;
    const config = getGuildConfig(guild.id);
    const everyone = guild.roles.everyone;

    let locked = 0;
    let skipped = 0;
    let failed = 0;
    for (const channel of guild.channels.cache.filter((c) => c.type === ChannelType.GuildText).values()) {
        const previous = sendMessagesState(channel, everyone.id);
        if (previous === false || config.lockedChannels[channel.id]) {
            skipped++;
            continue;
        }
        try {
            await channel.permissionOverwrites.edit(everyone, { SendMessages: false });
            config.lockedChannels[channel.id] = { lockedAt: Date.now(), lockedBy: interaction.user.id, previousSendMessages: previous };
            saveGuildConfig(guild.id);
            locked++;
        } catch {
            failed++;
        }
    }
    saveGuildConfig(guild.id);

    return interaction.editReply({ content: null, embeds: [
        new EmbedBuilder()
            .setTitle('Verrouillage global terminé')
            .setDescription(
                `**${locked}** salon(s) verrouillé(s).\n` +
                (skipped > 0 ? `**${skipped}** ignoré(s) (déjà verrouillés).\n` : '') +
                (failed > 0 ? `**${failed}** échoué(s) (permissions manquantes).\n` : '') +
                '\nUtilise `k!unlockall` pour tout rouvrir.'
            )
            .setColor('#FF0000')
            .setFooter({ text: `Par ${interaction.user.tag}` })
            .setTimestamp(),
    ] });
}

async function setVoiceMute(interaction, mute) {
    const channel = interaction.options.getChannel('salon');
    await interaction.deferReply({ flags: EPHEMERAL });

    let done = 0;
    for (const member of channel.members.values()) {
        if (await member.voice.setMute(mute).then(() => true, () => false)) done++;
    }
    return interaction.editReply(mute
        ? `**${done}** membre(s) mis en sourdine dans **${channel.name}**.`
        : `Sourdine retirée pour **${done}** membre(s) dans **${channel.name}**.`);
}

module.exports = {
    name: 'moderation',
    applySanction, // exporté pour les tests
    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        if (await denyUnlessPermitted(interaction, REQUIRED_PERMISSION[sub])) return;
        return handlers[sub](interaction);
    },
};
