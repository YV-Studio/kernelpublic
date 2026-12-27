'use strict';

// Informations d'affichage du manuel (!help) : catégorie, accès requis et statut Pro de chaque commande.
// Les contrôles d'accès réels sont faits par les commandes elles-mêmes (src/utils/permissions.js) :
// cette table ne fait que les documenter. `npm run check` vérifie qu'aucune commande n'est oubliée.

const PERMISSION_LABELS = {
    Administrator: 'Administrateur',
    ManageMessages: 'Gérer les messages',
    ManageChannels: 'Gérer les salons',
    ManageRoles: 'Gérer les rôles',
    BanMembers: 'Bannir des membres',
    KickMembers: 'Expulser des membres',
    ModerateMembers: 'Modérer les membres',
    MuteMembers: 'Rendre muet',
    MoveMembers: 'Déplacer des membres',
};

// emoji : nom de l'émoji d'application (portail développeur Discord > Emojis) affiché devant la catégorie.
const CATEGORIES = [
    { id: 'info', title: 'Informations', emoji: 'help_info' },
    { id: 'moderation', title: 'Modération', emoji: 'help_moderation' },
    { id: 'advanced', title: 'Modération avancée', emoji: 'help_advanced' },
    { id: 'roles', title: 'Rôles', emoji: 'help_roles' },
    { id: 'community', title: 'Communauté', emoji: 'help_community' },
    { id: 'economy', title: 'Économie', emoji: 'help_economy' },
    { id: 'alerts', title: 'Alertes', emoji: 'help_alerts' },
    { id: 'setup', title: 'Configuration', emoji: 'help_setup' },
    { id: 'support', title: 'Support', emoji: 'help_support' },
];

const admin = { perm: 'Administrator' };
const guildOwner = { guildOwner: true };
const strictGuildOwner = { strictGuildOwner: true };
const botOwner = { botOwner: true };
const perm = (name) => ({ perm: name });

// category : catégorie du manuel
// access   : accès requis (absent = tout le monde)
// pro      : fonctionnalité réservée aux serveurs Pro
// subs     : accès propre à certaines sous-commandes (remplace celui de la commande)
// dm       : la commande marche aussi en message privé au bot (sans serveur) ; les autres demandent un serveur
const META = {
    help: { category: 'info', dm: true },
    status: { category: 'info', dm: true },
    userinfo: { category: 'info', dm: true },
    serverinfo: { category: 'info' },
    avatar: { category: 'info', dm: true },
    mystats: { category: 'info' },
    top: { category: 'info' },
    rank: { category: 'info', pro: true },

    moderation: {
        category: 'moderation',
        subs: {
            ban: { access: perm('BanMembers') },
            unban: { access: perm('BanMembers') },
            kick: { access: perm('KickMembers') },
            mute: { access: perm('ModerateMembers') },
            unmute: { access: perm('ModerateMembers') },
            muteall: { access: perm('MuteMembers') },
            unmuteall: { access: perm('MuteMembers') },
            warn: { access: perm('ModerateMembers') },
            warnings: { access: perm('ModerateMembers'), private: true },
            clearwarnings: { access: admin },
            sanctions: { access: perm('ModerateMembers'), private: true },
            cas: { access: perm('ModerateMembers'), private: true },
            lock: { access: perm('ManageChannels') },
            unlock: { access: perm('ManageChannels') },
            lockall: { access: admin },
            unlockall: { access: admin },
            clear: { access: perm('ManageMessages') },
        },
    },
    addword: { category: 'moderation', access: perm('ManageMessages') },
    removeword: { category: 'moderation', access: perm('ManageMessages') },
    listwords: { category: 'moderation', access: perm('ManageMessages'), private: true },
    linkwhitelist: { category: 'moderation', access: admin },
    antispam: { category: 'moderation', access: admin },
    escalade: { category: 'moderation', access: admin, private: true },
    audit: { category: 'moderation', access: admin, private: true },
    depop: { category: 'moderation', access: perm('ManageChannels') },
    repop: { category: 'moderation', access: perm('ManageChannels') },
    depopall: { category: 'moderation', access: admin },
    repopall: { category: 'moderation', access: admin },
    move: { category: 'moderation', access: perm('MoveMembers') },

    setantiraid: { category: 'advanced', access: admin, pro: true },
    keyword: { category: 'advanced', access: admin, pro: true, subs: { liste: { access: admin, pro: true, private: true } } },
    modlogs: { category: 'advanced', access: admin, pro: true, private: true },
    config: { category: 'advanced', access: admin, pro: true, private: true },
    schedule: { category: 'advanced', access: admin, pro: true },

    addautorole: { category: 'roles', access: admin },
    removeautorole: { category: 'roles', access: admin },
    listautoroles: { category: 'roles' },
    'setup-role': { category: 'roles', access: admin },
    rolemenu: { category: 'roles', access: admin },
    temprole: { category: 'roles', access: perm('ManageRoles') },
    reactionrole: { category: 'roles', access: admin },
    reglement: { category: 'setup', access: admin },
    setlevelrole: { category: 'roles', access: admin, pro: true },
    levels: { category: 'roles', access: admin, private: true },
    leaderboard: { category: 'roles', pro: true },
    invitations: { category: 'community', subs: { classement: {}, activer: { access: admin }, desactiver: { access: admin } } },
    diagnostic: { category: 'setup', access: admin },
    starboard: { category: 'community', access: admin, pro: true, subs: { voir: { access: admin, pro: true, private: true } } },
    journal: { category: 'setup', access: admin, pro: true, subs: { voir: { access: admin, pro: true, private: true } } },
    antiabus: { category: 'moderation', access: admin, pro: true, subs: { voir: { access: admin, pro: true, private: true } } },
    verification: {
        category: 'setup', access: admin, pro: true,
        subs: { voir: { access: admin, pro: true, private: true }, desactiver: { access: admin, pro: false }, desinstaller: { access: admin, pro: false } },
    },

    sondage: {
        category: 'community',
        subs: {
            creer: {},
            terminer: { text: 'L\'auteur du sondage ou « Gérer les messages »' },
        },
    },
    giveaway: { category: 'community', access: perm('ManageMessages') },
    vocal: {
        category: 'community',
        subs: {
            config: { access: admin },
            panneau: { text: 'Le propriétaire du vocal temporaire' },
            desactiver: { access: admin },
            modele: { access: admin, pro: true },
            places: { access: admin, pro: true },
            role: { access: admin, pro: true },
            ajouter: { access: admin, pro: true },
            retirer: { access: admin },
        },
    },
    ticket: {
        category: 'community',
        subs: {
            config: { access: admin, pro: true },
            panneau: { access: admin, pro: true },
            fermer: { text: 'Le créateur du ticket ou le staff' },
            ajouter: { text: 'Le staff des tickets' },
            retirer: { text: 'Le staff des tickets' },
        },
    },
    suggestion: { category: 'community' },
    confession: { category: 'community' },
    anniversaire: { category: 'community' },
    rappel: { category: 'community', dm: true },
    partenariat: { category: 'community', access: admin },
    interserveur: {
        category: 'community',
        access: perm('ManageChannels'),
        subs: {
            generer: { access: perm('ManageChannels'), pro: true },
            lier: { access: perm('ManageChannels') },
            gerer: { access: perm('ManageChannels'), pro: true },
        },
    },

    daily: { category: 'economy' },
    route: { category: 'economy' },
    routetop: { category: 'economy' },
    paliers: { category: 'economy' },
    setroute: { category: 'economy', access: admin },
    addpalier: { category: 'economy', access: perm('ModerateMembers') },
    removepalier: { category: 'economy', access: perm('ModerateMembers') },
    owneraddargent: { category: 'economy', access: guildOwner },
    ownersubtractargent: { category: 'economy', access: guildOwner },
    definirargent: { category: 'economy', access: guildOwner },

    alert: { category: 'alerts', access: perm('ManageMessages') },
    twitch: { category: 'alerts', access: admin, pro: true },
    'youtube-set': { category: 'alerts', access: admin, pro: true },

    setlog: { category: 'setup', access: admin },
    setstartup: { category: 'setup', access: admin },
    setdashboard: { category: 'setup', access: admin },
    setbugreport: { category: 'setup', access: admin },
    setbirthday: { category: 'setup', access: admin },
    setsuggestion: { category: 'setup', access: admin },
    setconfession: { category: 'setup', access: admin },
    setvoicecounter: { category: 'setup', access: admin, pro: true },
    setgoalcounter: { category: 'setup', access: admin, pro: true },
    setembedcolor: { category: 'setup', access: admin, pro: true },
    setwelcome: { category: 'setup', access: admin, pro: true },
    setgoodbye: { category: 'setup', access: admin, pro: true },
    prefixe: { category: 'setup', access: admin },
    panneau: { category: 'setup', access: admin },
    permall: { category: 'setup', access: strictGuildOwner },
    unpermall: { category: 'setup', access: strictGuildOwner },

    bugreport: { category: 'support', dm: true },
    setpro: { category: 'support', access: botOwner, dm: true },
    viewserv: { category: 'support', access: botOwner, private: true, dm: true },
    dashboard: { category: 'support', private: true, dm: true },
    donnees: { category: 'support', private: true, dm: true },
    testbackup: { category: 'support', access: botOwner, private: true, dm: true, subs: { site: { access: botOwner, private: true } } },
};

// Accès d'une commande ou d'une de ses sous-commandes (la sous-commande remplace la commande).
function resolveAccess(commandName, subcommandName = null) {
    const meta = META[commandName] || {};
    const sub = subcommandName ? meta.subs?.[subcommandName] : null;
    return {
        access: sub && 'access' in sub ? sub.access : meta.access,
        pro: sub && 'pro' in sub ? sub.pro : Boolean(meta.pro),
        text: sub?.text || null,
        private: Boolean(sub?.private ?? meta.private),
    };
}

// Description lisible de l'accès requis, ex. : "Bannir des membres" ou "Administrateur - serveur Pro".
function describeAccess({ access, pro, text }) {
    let label = 'Tout le monde';
    if (text) label = text;
    else if (access?.botOwner) label = 'Propriétaire du bot uniquement';
    else if (access?.strictGuildOwner) label = 'Propriétaire du serveur uniquement';
    else if (access?.guildOwner) label = 'Propriétaire du serveur';
    else if (access?.perm) label = `Permission « ${PERMISSION_LABELS[access.perm] || access.perm} »`;
    return pro ? `${label} - serveur Pro` : label;
}

module.exports = { META, CATEGORIES, PERMISSION_LABELS, resolveAccess, describeAccess };
