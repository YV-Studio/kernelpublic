'use strict';

const { ApplicationCommandOptionType: Type, ChannelType } = require('discord.js');
const { UsageError } = require('./parser');

const CHANNEL_TYPE_LABELS = {
    [ChannelType.GuildText]: 'textuel',
    [ChannelType.GuildVoice]: 'vocal',
    [ChannelType.GuildAnnouncement]: 'd\'annonces',
    [ChannelType.GuildCategory]: 'catégorie',
    [ChannelType.GuildStageVoice]: 'de conférence',
    [ChannelType.GuildForum]: 'forum',
};

// Transforme les valeurs brutes lues par le parseur (identifiants) en objets Discord.
async function resolveOptions(message, leafOptions, values) {
    const { guild, client } = message;
    const resolved = new Map();

    for (const option of leafOptions) {
        if (!values.has(option.name)) continue;
        const raw = values.get(option.name);

        switch (option.type) {
        case Type.User: {
            const user = await client.users.fetch(raw.id).catch(() => null);
            if (!user) throw new UsageError(`Membre introuvable pour \`${option.name}\` (\`${raw.id}\`).`);
            const member = guild ? await guild.members.fetch(raw.id).catch(() => null) : null;
            resolved.set(option.name, { user, member });
            break;
        }
        case Type.Role: {
            if (!guild) throw new UsageError(`L'option \`${option.name}\` demande un serveur.`);
            const role = guild.roles.cache.get(raw.id) || await guild.roles.fetch(raw.id).catch(() => null);
            if (!role) throw new UsageError(`Rôle introuvable pour \`${option.name}\` (\`${raw.id}\`).`);
            resolved.set(option.name, role);
            break;
        }
        case Type.Channel: {
            if (!guild) throw new UsageError(`L'option \`${option.name}\` demande un serveur.`);
            const channel = guild.channels.cache.get(raw.id) || await guild.channels.fetch(raw.id).catch(() => null);
            if (!channel) throw new UsageError(`Salon introuvable pour \`${option.name}\` (\`${raw.id}\`).`);
            if (option.channelTypes && !option.channelTypes.includes(channel.type)) {
                const wanted = [...new Set(option.channelTypes.map((type) => CHANNEL_TYPE_LABELS[type] || 'adapté'))].join(' ou ');
                throw new UsageError(`${channel} n'est pas un salon valide pour \`${option.name}\` (type attendu : ${wanted}).`);
            }
            resolved.set(option.name, channel);
            break;
        }
        default:
            resolved.set(option.name, raw);
        }
    }
    return resolved;
}

// Reproduit la partie de l'API des options de commande utilisée par les gestionnaires.
class PrefixOptions {
    constructor(subcommand, resolved) {
        this._subcommand = subcommand;
        this._resolved = resolved;
    }

    getSubcommand(required = true) {
        if (!this._subcommand && required) throw new TypeError('Cette commande n\'a pas de sous-commande.');
        return this._subcommand;
    }

    getSubcommandGroup() {
        return null;
    }

    _get(name) {
        return this._resolved.has(name) ? this._resolved.get(name) : null;
    }

    getString(name) { return this._get(name); }
    getInteger(name) { return this._get(name); }
    getNumber(name) { return this._get(name); }
    getBoolean(name) { return this._get(name); }
    getRole(name) { return this._get(name); }
    getChannel(name) { return this._get(name); }
    getAttachment(name) { return this._get(name); }
    getUser(name) { return this._get(name)?.user ?? null; }
    getMember(name) { return this._get(name)?.member ?? null; }
}

module.exports = { resolveOptions, PrefixOptions };
