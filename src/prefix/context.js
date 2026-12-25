'use strict';

// Objet passé aux gestionnaires de commandes. Il reproduit la partie de l'API d'une interaction de
// commande que les gestionnaires utilisent (user, member, guild, options, reply, deferReply, editReply,
// followUp...) mais s'appuie sur le message qui contient la commande.

const { MessageFlags, MessageFlagsBitField, RESTJSONErrorCodes } = require('discord.js');
const { PREFIX } = require('../config');
const logger = require('../utils/logger');
const { PRIVATE_REPLIES, TEMPORARY_REPLIES } = require('./behavior');
const { getPrefix, localizePayload } = require('./prefixes');

const DM_SENT_NOTICE = 'Réponse envoyée en message privé.';
const DM_CLOSED_NOTICE = 'Je n\'ai pas pu t\'écrire en message privé : autorise les messages privés des membres de ce serveur, puis relance la commande.';
const NOTICE_LIFETIME_MS = 10_000;

// Le texte de secours d'une réponse privée contient parfois un code de connexion.
async function sendPrivatePayload(send, options, fallbackText) {
    try {
        return await send(options);
    } catch (error) {
        if (!fallbackText || error.code !== RESTJSONErrorCodes.InvalidFormBodyOrContentType) throw error;
        return send({ content: fallbackText });
    }
}

// Sépare le contenu du message de l'indicateur "éphémère", qui n'existe pas pour un message de salon.
function normalizePayload(payload) {
    const options = typeof payload === 'string' ? { content: payload } : { ...payload };
    let ephemeral = options.ephemeral === true;
    delete options.ephemeral;
    delete options.fetchReply;
    delete options.withResponse;

    if (options.flags !== undefined && options.flags !== null) {
        const flags = new MessageFlagsBitField(options.flags);
        if (flags.has(MessageFlags.Ephemeral)) {
            ephemeral = true;
            flags.remove(MessageFlags.Ephemeral);
        }
        if (flags.bitfield) options.flags = flags.bitfield;
        else delete options.flags;
    }
    return { options, ephemeral };
}

class PrefixInteraction {
    constructor({ message, member, commandName, subcommand, options }) {
        this.message = message;
        this.member = member;
        this.commandName = commandName;
        this.subcommand = subcommand;
        this.options = options;

        this.deferred = false;
        this.replied = false;
        this.replyMessage = null;

        const key = subcommand ? `${commandName}:${subcommand}` : commandName;
        this._private = PRIVATE_REPLIES.has(commandName) || PRIVATE_REPLIES.has(key);
        this._lifetimeMs = TEMPORARY_REPLIES.get(key) ?? TEMPORARY_REPLIES.get(commandName) ?? 0;
        this._deferredEphemeral = false;
        this._dmFailed = false;
        this._dmNotified = false;
    }

    get id() { return this.message.id; }
    get createdTimestamp() { return this.message.createdTimestamp; }
    get client() { return this.message.client; }
    get user() { return this.message.author; }
    get guild() { return this.message.guild; }
    get guildId() { return this.message.guildId; }
    get channel() { return this.message.channel; }
    get channelId() { return this.message.channelId; }
    get memberPermissions() { return this.member?.permissions ?? null; }

    inGuild() { return Boolean(this.message.guild); }
    isRepliable() { return true; }
    isChatInputCommand() { return true; }
    isButton() { return false; }
    isModalSubmit() { return false; }
    isStringSelectMenu() { return false; }

    // Normalise la réponse et adapte les citations de commandes au préfixe du serveur (lu à chaque envoi :
    // une commande qui change le préfixe répond déjà avec le nouveau).
    _prepare(payload) {
        const result = normalizePayload(payload);
        result.options = localizePayload(result.options, getPrefix(this.guild?.id));
        return result;
    }

    // Supprime le message de commande (utile quand il contient un texte qui ne doit pas rester affiché).
    deleteInvocation() {
        return this.message.delete().catch(() => null);
    }

    _expireLater(sent, lifetimeMs = this._lifetimeMs) {
        if (sent && lifetimeMs > 0) setTimeout(() => sent.delete().catch(() => {}), lifetimeMs).unref();
    }

    async _sendInChannel(options, lifetimeMs, privateFallback) {
        try {
            const send = (payload) => this.message.reply({
                ...payload,
                allowedMentions: { ...(payload.allowedMentions || {}), repliedUser: false },
                failIfNotExists: false,
            });
            const sent = !this.guild && privateFallback
                ? await sendPrivatePayload(send, options, privateFallback)
                : await send(options);
            this._expireLater(sent, lifetimeMs);
            return sent;
        } catch (error) {
            if (!this.guild && this.commandName === 'dashboard') {
                logger.warn('dashboard', `Réponse au MP impossible (code ${error.code ?? 'inconnu'})`);
                if (error.code === RESTJSONErrorCodes.CannotReplyWithoutPermissionToReadMessageHistory ||
                    error.code === RESTJSONErrorCodes.CannotReferenceAMessageWithoutPermissionToReadMessageHistory) {
                    return sendPrivatePayload((payload) => this.channel.send(payload), options, privateFallback);
                }
                if (error.code === RESTJSONErrorCodes.MessageBlockedByHarmfulLinksFilter) {
                    return this.channel.send('Discord a bloqué le lien du tableau de bord. Signale-le au propriétaire du bot.');
                }
                return null;
            }
            logger.warn('prefix', `Réponse impossible dans ${this.channel?.id} (${this.commandName})`, error);
            return null;
        }
    }

    async _sendPrivately(options, privateFallback) {
        if (this._dmFailed) return null;
        try {
            const sent = await sendPrivatePayload((payload) => this.user.send(payload), options, privateFallback);
            if (!this._dmNotified) {
                this._dmNotified = true;
                await this._sendInChannel({ content: DM_SENT_NOTICE }, NOTICE_LIFETIME_MS);
            }
            return sent;
        } catch (error) {
            this._dmFailed = true;
            let notice = DM_CLOSED_NOTICE;
            if (this.commandName === 'dashboard') {
                const hint = `Tu peux écrire \`${PREFIX}dashboard\` directement en MP au bot.`;
                notice = error.code === RESTJSONErrorCodes.CannotSendMessagesToThisUser
                    ? `Discord refuse mon MP. Vérifie tes paramètres de messages privés. ${hint}`
                    : `L’envoi du message privé a échoué. ${hint}`;
                logger.warn('dashboard', `Échec du MP (code ${error.code ?? 'inconnu'})`);
            }
            await this._sendInChannel({ content: notice }, NOTICE_LIFETIME_MS);
            return null;
        }
    }

    _deliver(options, ephemeral, privateFallback) {
        // En message privé, la conversation est déjà privée : on répond là, sans détour.
        return this._private && ephemeral && this.guild
            ? this._sendPrivately(options, privateFallback)
            : this._sendInChannel(options, undefined, privateFallback);
    }

    async reply(payload, privateFallback) {
        const { options, ephemeral } = this._prepare(payload);
        const sent = await this._deliver(options, ephemeral || (this.deferred && this._deferredEphemeral), privateFallback);
        this.replied = true;
        if (!this.replyMessage) this.replyMessage = sent;
        return sent;
    }

    async deferReply(payload = {}) {
        this.deferred = true;
        this._deferredEphemeral = normalizePayload(payload).ephemeral;
        if (!(this._private && this._deferredEphemeral && this.guild)) await this.channel.sendTyping?.().catch(() => {});
    }

    async editReply(payload) {
        const { options, ephemeral } = this._prepare(payload);
        if (!this.replyMessage) {
            const sent = await this._deliver(options, ephemeral || this._deferredEphemeral);
            this.replied = true;
            this.replyMessage = sent;
            return sent;
        }
        try {
            return await this.replyMessage.edit(options);
        } catch (error) {
            logger.warn('prefix', `Modification de la réponse impossible (${this.commandName})`, error);
            return null;
        }
    }

    async followUp(payload) {
        const { options, ephemeral } = this._prepare(payload);
        const sent = await this._deliver(options, ephemeral);
        this.replied = true;
        if (!this.replyMessage) this.replyMessage = sent;
        return sent;
    }

    async fetchReply() {
        return this.replyMessage;
    }

    async deleteReply() {
        await this.replyMessage?.delete().catch(() => {});
    }
}

module.exports = { PrefixInteraction, normalizePayload };
