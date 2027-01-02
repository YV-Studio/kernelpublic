'use strict';

const { PREFIX } = require('../config');
const { loadCommands } = require('../commands');
const logger = require('../utils/logger');
const { errorCode, describeError } = require('../utils/errorCodes');
const { isTrusted } = require('../utils/permissions');
const { safeReply } = require('../utils/replies');
const { checkCommandRate, isExempt } = require('../services/overload');
const { lookupCommand } = require('./lookup');
const { parseInvocation, UsageError } = require('./parser');
const { resolveOptions, PrefixOptions } = require('./options');
const { PrefixInteraction } = require('./context');
const { formatUsage } = require('./usage');
const { getPrefix, localizeText } = require('./prefixes');
const { DM_COMMANDS, dmCommandList } = require('./dm');
const { isUserBlacklisted, refusalText } = require('../services/blacklist');

const handlers = loadCommands();
const COMMAND_NAME = /^[-_\p{L}\p{N}]+$/u;

// Sépare "k!nom arguments" en { name, tail }. Retourne null si le message n'est pas une commande.
// Le préfixe ne tient pas compte des majuscules (les claviers de téléphone en mettent souvent une au début).
// Mentionner le bot ("@Bot help") fonctionne toujours : c'est le secours si le préfixe du serveur est oublié.
function splitInvocation(content, prefix = PREFIX, botId = null) {
    let rest = null;
    if (content.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase()) {
        rest = content.slice(prefix.length);
    } else if (botId) {
        const mention = new RegExp(`^<@!?${botId}>\\s+`).exec(content);
        if (mention) rest = content.slice(mention[0].length);
    }
    if (rest === null) return null;

    const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(rest);
    if (!match || !COMMAND_NAME.test(match[1])) return null;
    return { name: match[1], tail: match[2] || '' };
}

const quietReply = (message, content) => message.reply({
    content: localizeText(content, getPrefix(message.guild?.id)),
    allowedMentions: { parse: [], repliedUser: false },
    failIfNotExists: false,
}).catch(() => null);

async function replyUsageError(message, definition, error, target) {
    const usage = formatUsage(definition, error.subcommand || target.subcommand);
    const help = `${PREFIX}help ${target.shortcut ? target.subcommand : definition.name}`;
    await quietReply(message, `${error.message}\nSyntaxe : \`${usage}\`\nDétails : \`${help}\``);
}

// Exécute le message comme commande si son premier mot est une commande connue.
// Retourne true quand le message a été pris en charge (même en cas d'erreur d'arguments).
// Membre blacklisté par le propriétaire du bot : rien ne s'exécute. Un seul message d'explication toutes les 6 heures
// (pour qu'il ne croie pas à une panne), puis le silence.
const blacklistNotified = new Map();
async function refuseBlacklisted(message) {
    const last = blacklistNotified.get(message.author.id) || 0;
    if (Date.now() - last < 6 * 60 * 60 * 1000) return;
    blacklistNotified.set(message.author.id, Date.now());
    if (blacklistNotified.size > 1000) for (const [userId, at] of blacklistNotified) if (Date.now() - at > 6 * 60 * 60 * 1000) blacklistNotified.delete(userId);
    await quietReply(message, refusalText(message.author.id));
}

async function handlePrefixCommand(message, member) {
    const invocation = splitInvocation(message.content, getPrefix(message.guild?.id), message.client?.user?.id);
    if (!invocation) return false;

    const target = lookupCommand(invocation.name);
    if (!target) return false;
    const { definition } = target;

    // k!donnees reste ouvert à une personne exclue : ses droits sur ses données ne dépendent pas de son accès au bot.
    if (isUserBlacklisted(message.author.id) && definition.name !== 'donnees') {
        await refuseBlacklisted(message);
        return true;
    }

    // En message privé, seules les commandes qui n'ont pas besoin d'un serveur répondent.
    if (!message.guild && !DM_COMMANDS.has(definition.name)) {
        await quietReply(message, `Cette commande agit sur un serveur : écris-la dans un salon. En message privé, tu peux utiliser : ${dmCommandList()}.`);
        return true;
    }

    const handler = handlers.get(definition.name);
    if (!handler) {
        await quietReply(message, 'Cette commande n\'est pas disponible.');
        return true;
    }

    // Limite de débit par membre : elle ne bloque que celui qui envoie trop de commandes.
    const limit = isExempt(definition.name) || (member && isTrusted(member, message.guild.id)) ? null : checkCommandRate(message.author.id);
    if (limit) {
        if (limit.notify) await quietReply(message, `Tu envoies trop de commandes à la suite. Réessaie dans ${limit.remaining} secondes.`);
        return true;
    }

    let parsed;
    let resolved;
    try {
        parsed = parseInvocation(definition, invocation.tail, {
            forcedSubcommand: target.subcommand,
            attachments: [...message.attachments.values()],
        });
        resolved = await resolveOptions(message, parsed.leaf, parsed.values);
    } catch (error) {
        if (!(error instanceof UsageError)) throw error;
        await replyUsageError(message, definition, error, target);
        return true;
    }

    const interaction = new PrefixInteraction({
        message,
        member,
        commandName: definition.name,
        subcommand: parsed.subcommand,
        options: new PrefixOptions(parsed.subcommand, resolved),
    });

    try {
        await handler.execute(interaction);
    } catch (error) {
        logger.error('commande', `Erreur ${errorCode(error)} sur ${PREFIX}${definition.name}`, error);
        await safeReply(interaction, `${describeError(error)} Réessaie dans un instant ou signale ce code avec \`${PREFIX}bugreport\`.`);
    }
    return true;
}

module.exports = { handlePrefixCommand, splitInvocation };
