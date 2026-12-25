'use strict';

// Panneau de configuration : envoyé automatiquement dans le premier salon utilisable quand le bot arrive sur un
// serveur (et à la demande avec k!panneau). Il affiche l'état des réglages obligatoires en direct, des menus pour
// les régler, et donne accès au guide complet (démarrage pas à pas, accès au bot, manuel de toutes les commandes).

const {
    EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, RoleSelectMenuBuilder, ChannelSelectMenuBuilder, ChannelType,
} = require('discord.js');
const { BOT_NAME, PREFIX, limits, overload } = require('../config');
const { COLORS } = require('../utils/embeds');
const { getGuildConfig, saveGuildConfig } = require('../storage/guildConfig');
const { getPrefix, localizePayload } = require('../prefix/prefixes');
const { CATEGORIES } = require('../commands/meta');
const { countCommands, totalCommands } = require('./help');
const { EDIT_ID } = require('./rules');

const PAGE_ID = 'setup_page';
const ROLES_ID = 'setup_roles';
const LOG_ID = 'setup_log';
const REFRESH_ID = 'setup_refresh';
const REPOST_DELAY_MS = 10 * 60 * 1000;

// Permissions dont le bot a besoin pour toutes ses fonctions (« Administrateur » les couvre toutes).
const REQUIRED_PERMISSIONS = [
    ['ViewChannel', 'Voir les salons'],
    ['SendMessages', 'Envoyer des messages'],
    ['EmbedLinks', 'Intégrer des liens'],
    ['ReadMessageHistory', 'Voir les anciens messages'],
    ['AddReactions', 'Ajouter des réactions'],
    ['ManageMessages', 'Gérer les messages'],
    ['ManageRoles', 'Gérer les rôles'],
    ['ManageChannels', 'Gérer les salons'],
    ['ManageWebhooks', 'Gérer les webhooks'],
    ['KickMembers', 'Expulser des membres'],
    ['BanMembers', 'Bannir des membres'],
    ['ModerateMembers', 'Exclure temporairement des membres'],
    ['MoveMembers', 'Déplacer des membres'],
    ['MuteMembers', 'Rendre muets des membres'],
];

// ---------------------------------------------------------------------------------------------------------------
// État du serveur
// ---------------------------------------------------------------------------------------------------------------

function inspectGuild(guild) {
    const config = getGuildConfig(guild.id);
    const me = guild.members.me;

    const hasAll = me?.permissions?.has('Administrator') === true;
    const missingPermissions = hasAll ? [] : REQUIRED_PERMISSIONS.filter(([flag]) => !me?.permissions?.has(flag)).map(([, label]) => label);

    const myPosition = me?.roles?.highest?.position ?? 0;
    const rolesAboveMe = guild.roles.cache.filter((role) => role.id !== guild.id && !role.managed && role.position > myPosition).size;

    return {
        config,
        missingPermissions,
        rolesAboveMe,
        accessRoleIds: config.commandRoleIds.filter((id) => guild.roles.cache.has(id)),
        logChannel: (config.logChannelId && guild.channels.cache.get(config.logChannelId)) || null,
        rulesPublished: Boolean(config.rules.messageId),
        autoRoles: config.autoRoleIds.filter((id) => guild.roles.cache.has(id)).length,
        prefix: getPrefix(guild.id),
        canReadAudit: hasAll || me?.permissions?.has('ViewAuditLog') === true,
    };
}

// Salons textuels où le bot peut écrire, dans l'ordre d'affichage de Discord : d'abord les salons sans catégorie,
// puis ceux de chaque catégorie, de haut en bas.
function findSendableChannels(guild) {
    const me = guild.members.me;
    const order = (channel) => (channel.parent ? [channel.parent.rawPosition + 1, channel.rawPosition] : [0, channel.rawPosition]);
    return [...guild.channels.cache.values()]
        .filter((channel) => channel.type === ChannelType.GuildText)
        .filter((channel) => channel.permissionsFor(me)?.has(['ViewChannel', 'SendMessages', 'EmbedLinks']))
        .sort((a, b) => {
            const [categoryA, positionA] = order(a);
            const [categoryB, positionB] = order(b);
            return categoryA - categoryB || positionA - positionB;
        });
}

// ---------------------------------------------------------------------------------------------------------------
// Panneau
// ---------------------------------------------------------------------------------------------------------------

const line = (status, title, detail) => `\`[${status}]\` **${title}** : ${detail}`;

function buildPanelEmbed(guild) {
    const state = inspectGuild(guild);

    const required = [
        state.missingPermissions.length === 0
            ? line('OK', 'Permissions du bot', 'toutes les permissions nécessaires sont accordées.')
            : line('À faire', 'Permissions du bot', `il me manque : ${state.missingPermissions.join(', ')}. Le plus simple : me donner la permission « Administrateur ».`),
        state.rolesAboveMe === 0
            ? line('OK', 'Position de mon rôle', 'mon rôle est au-dessus de tous les autres.')
            : line('À vérifier', 'Position de mon rôle', `${state.rolesAboveMe} rôle(s) sont au-dessus du mien : je ne peux pas les attribuer ni sanctionner leurs membres. Normal pour la direction ; sinon, monte mon rôle (Paramètres du serveur > Rôles).`),
        state.accessRoleIds.length > 0
            ? line('OK', 'Rôles qui ont accès au bot', `${state.accessRoleIds.map((id) => `<@&${id}>`).join(' ')} (toutes les commandes).`)
            : line('À faire', 'Rôles qui ont accès au bot', `aucun : seuls les membres « Administrateur » peuvent configurer le bot. Choisis les rôles du staff dans le premier menu ci-dessous (propriétaire du serveur) ou avec \`${PREFIX}permall @rôle\`.`),
        state.logChannel
            ? line('OK', 'Salon de logs de modération', `${state.logChannel}.`)
            : line('À faire', 'Salon de logs de modération', `non défini. Choisis-le dans le second menu ou avec \`${PREFIX}setlog #salon\`.`),
    ];
    const recommended = [
        line(state.rulesPublished ? 'OK' : 'Conseillé', 'Règlement', state.rulesPublished ? 'publié.' : `\`${PREFIX}reglement editer\` puis \`${PREFIX}reglement publier\` (bouton « Accepter » avec rôle).`),
        line(state.autoRoles > 0 ? 'OK' : 'Conseillé', 'Rôles automatiques', state.autoRoles > 0 ? `${state.autoRoles} rôle(s) donné(s) aux nouveaux membres.` : `\`${PREFIX}addautorole @rôle\` pour les nouveaux membres.`),
        line(state.canReadAudit ? 'OK' : 'Conseillé', 'Journal d\'audit', state.canReadAudit ? 'je vois qui a banni, expulsé ou mis en timeout dans Discord : ces actions entrent dans l\'historique des cas.' : 'donne-moi la permission « Voir les logs du serveur » pour savoir QUI a banni ou expulsé à la main (sinon l\'auteur reste inconnu).'),
        line(state.config.antiSpam ? 'OK' : 'Conseillé', 'Anti-spam', state.config.antiSpam ? 'activé.' : `\`${PREFIX}antispam activer\`.`),
        line('Info', 'Préfixe des commandes', `\`${state.prefix}\` (modifiable avec \`${PREFIX}prefixe\`). Mentionner le bot (\`@${BOT_NAME} help\`) marche toujours.`),
        line(state.config.isPro ? 'OK' : 'Info', 'Version Pro', state.config.isPro ? 'activée sur ce serveur.' : `non activée : anti-raid, niveaux, interserveur, alertes... sont réservés aux serveurs Pro (activés par le propriétaire du bot).`),
    ];

    return new EmbedBuilder()
        .setTitle(`Configuration de ${BOT_NAME}`)
        .setDescription([
            `Merci d'avoir ajouté **${BOT_NAME}** ! Ce panneau t'aide à tout mettre en place, étape par étape.`,
            '',
            '**À régler en premier (obligatoire)**',
            ...required,
            '',
            '**Ensuite (conseillé)**',
            ...recommended,
            '',
            `Ouvre le **guide complet** avec le premier menu : démarrage pas à pas, qui a accès au bot, et le manuel des **${totalCommands()} commandes**. Les menus de réglage sont réservés aux administrateurs.`,
        ].join('\n'))
        .setColor(COLORS.primary)
        .setFooter({ text: `${BOT_NAME} \u00B7 Panneau de configuration` })
        .setTimestamp();
}

function buildPanelComponents(guild) {
    const { accessRoleIds, logChannel } = inspectGuild(guild);

    const pages = new StringSelectMenuBuilder()
        .setCustomId(PAGE_ID)
        .setPlaceholder('Ouvrir le guide complet')
        .addOptions(
            { label: 'Démarrage rapide', value: 'start', description: 'Toutes les étapes de configuration, dans l\'ordre' },
            { label: 'Accès au bot : rôles et permissions', value: 'access', description: 'Qui peut utiliser quelles commandes' },
            { label: 'Manuel : guide de syntaxe', value: 'help:syntax', description: 'Comment écrire une commande' },
            ...CATEGORIES.map((category) => ({
                label: `Manuel : ${category.title}`.slice(0, 100),
                value: `help:${category.id}`,
                description: `${countCommands(category.id)} commandes`,
            }))
        );

    const roles = new RoleSelectMenuBuilder()
        .setCustomId(ROLES_ID)
        .setPlaceholder('Rôles qui ont accès à TOUTES les commandes (propriétaire du serveur)')
        .setMinValues(0)
        .setMaxValues(limits.commandRoles);
    if (accessRoleIds.length > 0) roles.setDefaultRoles(...accessRoleIds.slice(0, limits.commandRoles));

    const log = new ChannelSelectMenuBuilder()
        .setCustomId(LOG_ID)
        .setPlaceholder('Salon de logs de modération')
        .setChannelTypes(ChannelType.GuildText)
        .setMinValues(1)
        .setMaxValues(1);
    if (logChannel) log.setDefaultChannels(logChannel.id);

    return [
        new ActionRowBuilder().addComponents(pages),
        new ActionRowBuilder().addComponents(roles),
        new ActionRowBuilder().addComponents(log),
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(REFRESH_ID).setLabel('Actualiser l\'état').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId(EDIT_ID).setLabel('Modifier le règlement').setStyle(ButtonStyle.Primary)
        ),
    ];
}

function buildPanelMessage(guild) {
    return { embeds: [buildPanelEmbed(guild)], components: buildPanelComponents(guild) };
}

// ---------------------------------------------------------------------------------------------------------------
// Pages du guide
// ---------------------------------------------------------------------------------------------------------------

function quickStartEmbeds() {
    const mandatory = [
        '**Étape 1 : permissions et rôle du bot**',
        'Donne-moi la permission « Administrateur », ou au minimum : ' + REQUIRED_PERMISSIONS.map(([, label]) => label).join(', ') + '.',
        'Dans Paramètres du serveur > Rôles, place **mon rôle au-dessus** des rôles que je dois gérer (membres, rôles de niveau, rôle du règlement) : sinon je ne peux ni sanctionner ni attribuer ces rôles.',
        '',
        '**Étape 2 : qui a accès au bot**',
        'Les membres « Administrateur » peuvent tout faire. Pour donner accès à **toutes les commandes** à un rôle (modérateurs, staff...) : premier menu de réglage du panneau, ou `' + PREFIX + 'permall @rôle` (propriétaire du serveur uniquement). Liste : `' + PREFIX + 'permall`. Retrait : `' + PREFIX + 'unpermall @rôle`.',
        'Les autres membres utilisent les commandes qui correspondent à leurs permissions Discord (par exemple « Bannir des membres » pour `' + PREFIX + 'ban`). Détails dans la page « Accès au bot ».',
        '',
        '**Étape 3 : salon de logs**',
        '`' + PREFIX + 'setlog #salon` : sanctions, avertissements et actions de l\'auto-modération y sont enregistrés. Historique : `' + PREFIX + 'sanctions @membre`, `' + PREFIX + 'modlogs` (Pro).',
        '',
        '**Étape 4 : règlement**',
        '`' + PREFIX + 'reglement editer` (texte modifiable), `' + PREFIX + 'reglement role @rôle` (rôle donné à l\'acceptation), `' + PREFIX + 'reglement publier #salon`.',
    ].join('\n');

    const next = [
        '**Étape 5 : arrivée des membres**',
        '`' + PREFIX + 'addautorole @rôle` : rôle donné automatiquement (max 10). `' + PREFIX + 'setwelcome` et `' + PREFIX + 'setgoodbye` : messages d\'arrivée et de départ (Pro).',
        '',
        '**Étape 6 : protection du serveur**',
        '`' + PREFIX + 'antispam activer` (anti-spam et anti-flood), `' + PREFIX + 'addword mot` (mots interdits), `' + PREFIX + 'linkwhitelist` (où les liens sont autorisés). Pro : `' + PREFIX + 'setantiraid` (anti-raid), `' + PREFIX + 'keyword` (sanctions automatiques).',
        'Outils de modération : `' + PREFIX + 'ban`, `' + PREFIX + 'kick`, `' + PREFIX + 'mute`, `' + PREFIX + 'warn`, `' + PREFIX + 'lock`, `' + PREFIX + 'clear`, `' + PREFIX + 'depop`.',
        '',
        '**Étape 7 : vie du serveur (facultatif)**',
        'Salons spéciaux : `' + PREFIX + 'setsuggestion`, `' + PREFIX + 'setconfession`, `' + PREFIX + 'setbirthday`, `' + PREFIX + 'setdashboard`, `' + PREFIX + 'setstartup`, `' + PREFIX + 'setbugreport`, `' + PREFIX + 'setvoicecounter`, `' + PREFIX + 'setgoalcounter`.',
        'Animation : `' + PREFIX + 'sondage`, `' + PREFIX + 'giveaway`, `' + PREFIX + 'setup-role`, `' + PREFIX + 'rolemenu`, `' + PREFIX + 'reactionrole`, `' + PREFIX + 'partenariat`.',
        '',
        '**Préfixe des commandes**',
        'Chaque serveur choisit son préfixe : `' + PREFIX + 'prefixe ?` (par exemple) le change, `' + PREFIX + 'prefixe reset` revient à `' + PREFIX + '`. Mentionner le bot (`@' + BOT_NAME + ' help`) fonctionne toujours, même si le préfixe est oublié.',
        '',
        '**Étape 8 : fonctions Pro**',
        'Niveaux (`' + PREFIX + 'setlevelrole`, `' + PREFIX + 'rank`), chat inter-serveurs (`' + PREFIX + 'interserveur`), alertes (`' + PREFIX + 'twitch`, `' + PREFIX + 'youtube-set`, `' + PREFIX + 'alert`), messages programmés (`' + PREFIX + 'schedule`), sauvegarde de la configuration (`' + PREFIX + 'config exporter`). La version Pro est activée par le propriétaire du bot.',
        '',
        `Toutes les commandes, leur syntaxe et leurs permissions : menu « Manuel » du panneau, ou \`${PREFIX}help\`.`,
    ].join('\n');

    return [
        new EmbedBuilder().setTitle('Démarrage rapide (1/2) : obligatoire').setDescription(mandatory).setColor(COLORS.primary),
        new EmbedBuilder().setTitle('Démarrage rapide (2/2) : pour aller plus loin').setDescription(next).setColor(COLORS.primary),
    ];
}

function accessEmbed(guild) {
    const { accessRoleIds } = inspectGuild(guild);
    const current = accessRoleIds.length > 0 ? accessRoleIds.map((id) => `<@&${id}>`).join(' ') : 'aucun pour le moment';

    return new EmbedBuilder()
        .setTitle('Accès au bot : qui peut faire quoi')
        .setDescription([
            '**Tout le monde** : informations, classements, rappels, sondages, confessions, suggestions, anniversaires, `' + PREFIX + 'help`.',
            '**Selon les permissions Discord** : chaque commande de modération ou de configuration demande une permission précise (le manuel l\'indique pour chacune). Exemples : « Bannir des membres » pour `' + PREFIX + 'ban`, « Gérer les messages » pour `' + PREFIX + 'clear`, « Gérer les salons » pour `' + PREFIX + 'lock`.',
            '**Membres « Administrateur »** : accès à toutes les commandes.',
            `**Rôles « accès total »** (\`${PREFIX}permall\`) : les membres de ces rôles utilisent **toutes** les commandes sans avoir « Administrateur ». Rôles actuels : ${current}.`,
            '**Propriétaire du serveur** : seul à gérer `' + PREFIX + 'permall` et `' + PREFIX + 'unpermall`, et à utiliser les commandes d\'économie réservées (`' + PREFIX + 'owneraddargent`...).',
            '',
            '**Règles qui s\'appliquent toujours**',
            '- Hiérarchie des rôles : même avec l\'accès total, on ne peut pas sanctionner un membre placé au même niveau ou au-dessus. Le bot non plus : son rôle doit être plus haut.',
            `- Limite de débit : au-delà de ${overload.threshold} commandes en ${overload.windowMs / 1000} secondes, un membre est bloqué ${overload.durationMs / 1000} secondes (les administrateurs et les rôles « accès total » sont exemptés).`,
            '- Les réponses sensibles (historique d\'un membre, mots interdits, configuration) sont envoyées en message privé.',
            '- Les administrateurs et les rôles « accès total » ne sont pas touchés par le filtrage automatique (spam, liens, mots interdits).',
            '',
            `**Propriétaire du bot** : il n'a aucun pouvoir sur ce serveur. Il peut seulement activer la version Pro (\`${PREFIX}setpro\`) et voir la liste des serveurs.`,
        ].join('\n'))
        .setColor(COLORS.primary);
}

// ---------------------------------------------------------------------------------------------------------------
// Publication
// ---------------------------------------------------------------------------------------------------------------

// Publie le panneau dans `channel`, ou dans le premier salon où le bot peut écrire. Retourne le message, ou null.
async function postSetupPanel(guild, channel = null) {
    const candidates = channel ? [channel] : findSendableChannels(guild).slice(0, 5);
    const payload = localizePayload(buildPanelMessage(guild), getPrefix(guild.id));

    for (const target of candidates) {
        const sent = await target.send(payload).catch(() => null);
        if (!sent) continue;
        const config = getGuildConfig(guild.id);
        config.setupPanel = { channelId: target.id, messageId: sent.id, postedAt: Date.now() };
        saveGuildConfig(guild.id);
        return sent;
    }
    return null;
}

module.exports = {
    PAGE_ID, ROLES_ID, LOG_ID, REFRESH_ID, REPOST_DELAY_MS, REQUIRED_PERMISSIONS,
    inspectGuild, findSendableChannels, buildPanelMessage, quickStartEmbeds, accessEmbed, postSetupPanel,
};
