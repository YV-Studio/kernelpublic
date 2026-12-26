'use strict';

const { ChannelType } = require('discord.js');
const { denyUnlessPermitted, denyUnlessPro } = require('../utils/permissions');
const { getGuildConfig } = require('../storage/guildConfig');
const { unsafeText } = require('../services/contentFilter');
const { tempVoice: limits } = require('../config');
const { missing } = require('../services/diagnostic');
const { PermissionFlagsBits } = require('discord.js');
const { saveGuildConfig } = require('../storage/guildConfig');
const voice = require('../services/tempVoice');
const { refreshPanel } = require('../interactions/tempVoice');

module.exports = {
    name: 'vocal',
    async execute(interaction) {
        const { guild, user, options } = interaction;
        const action = options.getSubcommand();
        if (action !== 'panneau' && await denyUnlessPermitted(interaction, 'Administrator')) return;

        return voice.serialize(guild.id, async () => {
            const settings = voice.settingsFor(guild);
            if (action === 'panneau') {
                const current = voice.controlledRoom(guild, user.id, interaction.channelId);
                if (!current) return interaction.reply('Lance cette commande dans le chat du vocal temporaire dont tu es propriétaire, en étant connecté au vocal.');
                const shown = await refreshPanel(current.channel, current.room, { create: true });
                if (!shown) return interaction.reply('Kernel ne peut pas publier le panneau. Vérifie ses permissions dans ce vocal.');
                return null;
            }
            if (action === 'desactiver') {
                settings.lobbyId = null;
                saveGuildConfig(guild.id);
                return interaction.reply('Création de vocaux désactivée. Les vocaux ouverts disparaîtront quand ils seront vides.');
            }

            // Options Pro du salon de création (principal par défaut) et salons supplémentaires.
            if (['modele', 'places', 'role', 'ajouter', 'retirer'].includes(action)) {
                const config = getGuildConfig(guild.id);
                if (action !== 'retirer' && await denyUnlessPro(interaction, config)) return;
                return proOption(interaction, settings, config, action);
            }

            const selectedLobby = options.getChannel('salon');
            const category = options.getChannel('categorie');
            if (selectedLobby || category) {
                const lobby = selectedLobby || guild.channels.cache.get(settings.lobbyId);
                if (lobby?.type !== ChannelType.GuildVoice || lobby.id === guild.afkChannelId || settings.rooms[lobby.id]) {
                    return interaction.reply('Choisis un vocal permanent, différent du salon AFK.');
                }
                const destination = category || lobby.parent;
                if (!voice.canConfigure(lobby, destination)) {
                    return interaction.reply('Kernel a besoin de voir le salon et de déplacer les membres. Vérifie aussi les permissions de gestion et de texte dans la catégorie de destination.');
                }
                settings.lobbyId = lobby.id;
                settings.categoryId = category?.id || null;
                saveGuildConfig(guild.id);
            }
            if (!settings.lobbyId) return interaction.reply('Vocaux temporaires désactivés. Pour les activer, utilise k!vocal config avec un salon vocal permanent.');

            const extras = Object.entries(settings.lobbies || {}).map(([id, info]) => `<#${id}>${info.template ? ` modèle « ${info.template} »` : ''}${info.limit ? `, ${info.limit} places` : ''}${info.roleId ? `, rôle <@&${info.roleId}>` : ''}`);
            const main = [settings.template && `modèle « ${settings.template} »`, settings.defaultLimit && `${settings.defaultLimit} places`, settings.creatorRoleId && `rôle <@&${settings.creatorRoleId}>`].filter(Boolean);
            const warnings = missing(guild.members.me, [PermissionFlagsBits.SetVoiceChannelStatus]).length
                ? '\nAttention : il manque la permission « Définir le statut du salon vocal » : le bouton Statut ne marchera pas.' : '';
            const failed = voice.lastProblem(guild);
            const trouble = failed ? `\nDernier vocal non créé (<t:${Math.floor(failed.at / 1000)}:R>) : ${failed.reason}. Détails : k!diagnostic.` : '';
            const location = settings.categoryId ? '<#' + settings.categoryId + '>' : 'catégorie du salon de création';
            return interaction.reply({
                content: 'Salon de création <#' + settings.lobbyId + '>\nDestination · ' + location
                    + (main.length ? '\nOptions Pro : ' + main.join(', ') : '')
                    + (extras.length ? '\nSalons de création supplémentaires : ' + extras.join(' | ') : '')
                    + '\nLes membres rejoignent le salon de création pour ouvrir leur vocal temporaire.' + warnings + trouble,
                allowedMentions: { parse: [] },
            });
        });
    },
};

// Options Pro. Cible : le salon de création principal, ou un salon supplémentaire (option salon:).
async function proOption(interaction, settings, config, action) {
    const { options } = interaction;
    const reply = (text) => interaction.reply({ content: text, allowedMentions: { parse: [] } });

    if (action === 'retirer') {
        const lobby = options.getChannel('salon');
        if (!settings.lobbies[lobby.id]) return reply('Ce salon n\'est pas un salon de création supplémentaire.');
        delete settings.lobbies[lobby.id];
        saveGuildConfig(interaction.guild.id);
        return reply(`Salon de création <#${lobby.id}> retiré. Les vocaux déjà ouverts restent jusqu'à ce qu'ils soient vides.`);
    }

    if (action === 'ajouter') {
        const lobby = options.getChannel('salon');
        const category = options.getChannel('categorie');
        if (lobby.id === settings.lobbyId || settings.lobbies[lobby.id]) return reply('Ce salon crée déjà des vocaux.');
        if (lobby.id === interaction.guild.afkChannelId || settings.rooms[lobby.id]) return reply('Choisis un vocal permanent, différent du salon AFK.');
        if (Object.keys(settings.lobbies).length >= limits.maxExtraLobbies) return reply(`Maximum ${limits.maxExtraLobbies} salons de création supplémentaires.`);
        if (!voice.canConfigure(lobby, category || lobby.parent)) return reply('Kernel a besoin de voir le salon et de déplacer les membres. Vérifie aussi ses permissions dans la catégorie (voir k!diagnostic).');
        settings.lobbies[lobby.id] = { categoryId: category?.id || null, template: null, limit: 0, roleId: null };
        saveGuildConfig(interaction.guild.id);
        return reply(`Salon de création <#${lobby.id}> ajouté. Règle-le avec \`k!vocal modele\`, \`k!vocal places\` et \`k!vocal role\` (option salon:).`);
    }

    // modele, places, role : sur le salon donné (supplémentaire) ou sur le principal.
    const target = options.getChannel('salon');
    let holder;
    let fields;
    if (target && target.id !== settings.lobbyId) {
        if (!settings.lobbies[target.id]) return reply('Ce salon n\'est pas un salon de création : ajoute-le d\'abord avec `k!vocal ajouter`.');
        holder = settings.lobbies[target.id];
        fields = { template: 'template', limit: 'limit', role: 'roleId' };
    } else {
        if (!settings.lobbyId) return reply('Choisis d\'abord le salon de création avec `k!vocal config`.');
        holder = settings;
        fields = { template: 'template', limit: 'defaultLimit', role: 'creatorRoleId' };
    }

    if (action === 'modele') {
        const text = (options.getString('texte') || '').trim();
        if (text) {
            if (!text.includes('{pseudo}')) return reply('Le modèle doit contenir {pseudo}. Exemple : `Salon de {pseudo}`.');
            const unsafe = unsafeText(config, text.replace(/\{pseudo\}/g, ''));
            if (unsafe) return reply('Modèle refusé : ' + unsafe + '.');
        }
        const previous = holder[fields.template];
        holder[fields.template] = text || null;
        saveGuildConfig(interaction.guild.id);
        // Les vocaux déjà ouverts qui portent encore l'ancien nom automatique suivent le nouveau modèle (comme depuis le site).
        const renamed = await voice.renameOpenRooms(interaction.guild, previous, holder === settings ? settings.lobbyId : target.id);
        const note = renamed.failures.length ? '\n' + voice.TEMPLATE_RENAME_FAILED : renamed.pending ? '\n' + voice.TEMPLATE_RENAME_PENDING : '';
        return reply((text ? `Modèle de nom : « ${text} ».` : 'Modèle de nom retiré.') + note);
    }
    if (action === 'places') {
        holder[fields.limit] = options.getInteger('nombre');
        saveGuildConfig(interaction.guild.id);
        return reply(holder[fields.limit] ? `Les nouveaux vocaux auront ${holder[fields.limit]} places.` : 'Les nouveaux vocaux auront des places illimitées.');
    }
    const role = options.getRole('role');
    if (role && (role.managed || role.id === interaction.guild.id)) return reply('Choisis un vrai rôle (ni @everyone, ni un rôle de bot).');
    holder[fields.role] = role?.id || null;
    saveGuildConfig(interaction.guild.id);
    return reply(role ? `Seuls les membres avec <@&${role.id}> peuvent créer un vocal ici.` : 'Tout le monde peut créer un vocal ici.');
}
