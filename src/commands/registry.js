'use strict';

// Définition (nom, description, options) de toutes les commandes. Chaque commande possède un
// fichier du même nom dans ce dossier. Ces définitions servent à la fois à lire les arguments d'un
// message (src/prefix/parser.js) et à générer le manuel (src/services/help.js).
//
// Les options suivent le format des options de commandes Discord, avec trois indications de plus :
//   - l'ordre des options est l'ordre dans lequel on les écrit après la commande ;
//   - single : le texte tient en un seul mot (identifiant, lien, date...), il ne prend pas le reste du message ;
//   - namedOnly : l'option ne s'écrit que sous la forme nom:valeur (ex. duree:30).
// Dans une commande, la dernière option de texte libre (sans single ni choices) prend tout le reste du message.
const { ApplicationCommandOptionType: Option, ChannelType } = require('discord.js');

const commandDefinitions = [
    {
        name: 'help', description: 'Afficher le manuel : toutes les commandes, leur syntaxe et les permissions requises',
        options: [
            { name: 'commande', description: 'Une commande à détailler (vide = sommaire)', type: Option.String, single: true },
        ],
    },
    {
        name: 'userinfo', description: 'Infos d\'un membre',
        options: [
            { name: 'membre', description: 'Le membre (vide = toi)', type: Option.User },
        ],
    },
    {
        name: 'sondage', description: 'Créer ou gérer un sondage',
        options: [
            {
                name: 'creer', description: 'Créer un nouveau sondage', type: Option.Subcommand,
                options: [
                    { name: 'question', description: 'La question (entre guillemets si elle contient des espaces)', type: Option.String, required: true, maxLength: 200 },
                    { name: 'options', description: 'Choix séparés par des virgules (2 à 9)', type: Option.String, required: true, maxLength: 500 },
                    { name: 'duree', description: 'Durée en minutes avant fermeture auto (vide = illimité)', type: Option.Integer, minValue: 1, maxValue: 10080, namedOnly: true },
                ],
            },
            {
                name: 'terminer', description: 'Fermer un sondage manuellement', type: Option.Subcommand,
                options: [
                    { name: 'message_id', description: 'ID du message du sondage', type: Option.String, required: true, single: true },
                ],
            },
        ],
    },
    {
        name: 'giveaway', description: 'Gérer les giveaways',
        options: [
            {
                name: 'start', description: 'Lancer un giveaway', type: Option.Subcommand,
                options: [
                    { name: 'duree', description: 'Durée (ex: 10m, 2h, 1d)', type: Option.String, required: true, single: true },
                    { name: 'salon', description: 'Salon (défaut: salon actuel)', type: Option.Channel, channelTypes: [ChannelType.GuildText] },
                    { name: 'lot', description: 'Ce que le gagnant remporte', type: Option.String, required: true, maxLength: 200 },
                    { name: 'gagnants', description: 'Nombre de gagnants (défaut: 1)', type: Option.Integer, minValue: 1, maxValue: 20, namedOnly: true },
                ],
            },
            {
                name: 'reroll', description: 'Retirer un nouveau gagnant', type: Option.Subcommand,
                options: [
                    { name: 'message-id', description: 'ID du message du giveaway', type: Option.String, required: true, single: true },
                ],
            },
            {
                name: 'end', description: 'Terminer un giveaway en avance', type: Option.Subcommand,
                options: [
                    { name: 'message-id', description: 'ID du message du giveaway', type: Option.String, required: true, single: true },
                ],
            },
            { name: 'list', description: 'Voir les giveaways actifs', type: Option.Subcommand },
        ],
    },
    { name: 'top', description: 'Classement des membres les plus actifs' },
    {
        name: 'anniversaire', description: 'Enregistrer ton anniversaire',
        options: [
            { name: 'date', description: 'Ta date au format JJ/MM (ex: 25/12)', type: Option.String, required: true, maxLength: 5, single: true },
        ],
    },
    {
        name: 'setbirthday', description: 'Définir le salon d\'annonces d\'anniversaires',
        options: [
            { name: 'salon', description: 'Salon textuel', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildText] },
        ],
    },
    { name: 'serverinfo', description: 'Informations sur le serveur' },
    {
        name: 'avatar', description: 'Afficher l\'avatar d\'un membre',
        options: [
            { name: 'membre', description: 'Le membre (vide = toi)', type: Option.User },
        ],
    },
    {
        name: 'rappel', description: 'Se faire rappeler quelque chose',
        options: [
            { name: 'minutes', description: 'Dans combien de minutes ?', type: Option.Integer, required: true, minValue: 1, maxValue: 1440 },
            { name: 'message', description: 'Le message du rappel', type: Option.String, required: true, maxLength: 500 },
        ],
    },
    {
        name: 'owneraddargent', description: 'Ajouter des pièces à un membre',
        options: [
            { name: 'utilisateur', description: 'Le membre concerné', type: Option.User, required: true },
            { name: 'montant', description: 'Montant à ajouter', type: Option.Integer, required: true, minValue: 1 },
        ],
    },
    {
        name: 'ownersubtractargent', description: 'Retirer des pièces à un membre',
        options: [
            { name: 'utilisateur', description: 'Le membre concerné', type: Option.User, required: true },
            { name: 'montant', description: 'Montant à retirer', type: Option.Integer, required: true, minValue: 1 },
        ],
    },
    {
        name: 'definirargent', description: 'Définir directement le solde d\'un membre',
        options: [
            { name: 'utilisateur', description: 'Le membre concerné', type: Option.User, required: true },
            { name: 'montant', description: 'Nouveau solde', type: Option.Integer, required: true, minValue: 0 },
        ],
    },
    { name: 'mystats', description: 'Voir tes propres statistiques sur le serveur' },
    {
        name: 'setconfession', description: 'Définir le salon des confessions anonymes',
        options: [
            { name: 'salon', description: 'Salon textuel', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildText] },
        ],
    },
    { name: 'confession', description: 'Poster une confession anonyme' },
    {
        name: 'setroute', description: 'Définir le salon Route de l\'Infini',
        options: [
            { name: 'salon', description: 'Salon textuel dédié au compteur', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildText] },
        ],
    },
    {
        name: 'route', description: 'Voir la progression Route de l\'Infini d\'un membre',
        options: [
            { name: 'membre', description: 'Le membre (vide = toi)', type: Option.User },
        ],
    },
    { name: 'routetop', description: 'Classement de la Route de l\'Infini' },
    { name: 'depop', description: 'Rendre ce salon invisible pour tous les rôles' },
    { name: 'repop', description: 'Restaurer les permissions d\'origine de ce salon' },
    { name: 'depopall', description: 'Rendre TOUS les salons textuels invisibles pour tous les rôles' },
    { name: 'repopall', description: 'Restaurer les permissions d\'origine de TOUS les salons dépopés' },
    {
        name: 'rank', description: 'Voir ton niveau de discussion (ou celui d\'un membre)',
        options: [
            { name: 'membre', description: 'Le membre (vide = toi)', type: Option.User },
        ],
    },
    { name: 'daily', description: 'Récupérer ton bonus quotidien de pièces (doublé sur les serveurs Pro)' },
    {
        name: 'setup-role', description: 'Bouton d\'auto-attribution de rôle',
        options: [
            { name: 'salon', description: 'Salon cible', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildText] },
            { name: 'role', description: 'Rôle à distribuer', type: Option.Role, required: true },
            { name: 'titre', description: 'Titre de l\'embed (entre guillemets s\'il contient des espaces)', type: Option.String, required: true, maxLength: 256 },
            { name: 'description', description: 'Description', type: Option.String, required: true, maxLength: 2000 },
            { name: 'emoji', description: 'Émoji du bouton (optionnel)', type: Option.String, single: true, namedOnly: true },
        ],
    },
    {
        name: 'alert', description: 'Alerte Stream/Vidéo',
        options: [
            { name: 'plateforme', description: 'Plateforme', type: Option.String, required: true, choices: [{ name: 'Twitch', value: 'twitch' }, { name: 'YouTube', value: 'youtube' }, { name: 'TikTok', value: 'tiktok' }] },
            { name: 'salon', description: 'Salon cible', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildText] },
            { name: 'ping', description: 'Mention', type: Option.String, required: true, choices: [{ name: '@everyone', value: 'everyone' }, { name: '@here', value: 'here' }, { name: 'Aucun', value: 'none' }] },
            { name: 'lien', description: 'URL', type: Option.String, required: true, single: true },
            { name: 'titre', description: 'Titre du live/vidéo', type: Option.String, required: true, maxLength: 200 },
        ],
    },
    {
        name: 'addautorole', description: 'Ajouter un rôle donné à tous les membres, anciens et nouveaux (max 10)',
        options: [
            { name: 'role', description: 'Le rôle à ajouter', type: Option.Role, required: true },
        ],
    },
    {
        name: 'removeautorole', description: 'Retirer un rôle de la liste des auto-rôles',
        options: [
            { name: 'role', description: 'Le rôle à retirer', type: Option.Role, required: true },
        ],
    },
    { name: 'listautoroles', description: 'Voir les rôles automatiques configurés' },
    {
        name: 'setvoicecounter', description: 'Salon compteur vocal',
        options: [
            { name: 'salon', description: 'Salon vocal', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildVoice] },
            { name: 'role-exclu', description: 'Rôle dont les membres ne sont pas comptés (vide = aucun)', type: Option.Role },
        ],
    },
    {
        name: 'setgoalcounter', description: 'Salon objectif membres',
        options: [
            { name: 'salon', description: 'Salon vocal', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildVoice] },
        ],
    },
    {
        name: 'addword', description: 'Ajouter un mot interdit (mot entier ; mot* début, *mot fin, *mot* partout)',
        options: [
            { name: 'mot', description: 'Le mot', type: Option.String, required: true, maxLength: 100 },
        ],
    },
    {
        name: 'removeword', description: 'Retirer un mot interdit',
        options: [
            { name: 'mot', description: 'Le mot', type: Option.String, required: true, maxLength: 100 },
        ],
    },
    { name: 'listwords', description: 'Liste des mots interdits' },
    {
        name: 'linkwhitelist', description: 'Gérer les salons/catégories où les liens sont autorisés',
        options: [
            {
                name: 'ajouter', description: 'Autoriser les liens dans un salon ou une catégorie', type: Option.Subcommand,
                options: [
                    { name: 'salon', description: 'Salon ou catégorie', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildText, ChannelType.GuildNews, ChannelType.GuildCategory] },
                ],
            },
            {
                name: 'retirer', description: 'Retirer un salon/catégorie de la whitelist des liens', type: Option.Subcommand,
                options: [
                    { name: 'salon', description: 'Salon ou catégorie', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildText, ChannelType.GuildNews, ChannelType.GuildCategory] },
                ],
            },
            { name: 'liste', description: 'Voir la liste des salons/catégories où les liens sont autorisés', type: Option.Subcommand },
            {
                name: 'role-ajouter', description: 'Autoriser les liens partout pour un rôle', type: Option.Subcommand,
                options: [
                    { name: 'role', description: 'Rôle concerné', type: Option.Role, required: true },
                ],
            },
            {
                name: 'role-retirer', description: 'Retirer un rôle de la whitelist des liens', type: Option.Subcommand,
                options: [
                    { name: 'role', description: 'Rôle concerné', type: Option.Role, required: true },
                ],
            },
        ],
    },
    {
        name: 'suggestion', description: 'Envoyer une suggestion',
        options: [
            { name: 'idee', description: 'Ta suggestion', type: Option.String, required: true, maxLength: 1500 },
        ],
    },
    {
        name: 'setsuggestion', description: 'Définir le salon de suggestions',
        options: [
            { name: 'salon', description: 'Salon textuel', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildText] },
        ],
    },
    {
        name: 'moderation', description: 'Commandes de modération (ban, kick, mute, warn, lock...)',
        options: [
            {
                name: 'ban', description: 'Bannir un membre', type: Option.Subcommand,
                options: [
                    { name: 'membre', description: 'Le membre', type: Option.User, required: true },
                    { name: 'raison', description: 'La raison', type: Option.String, maxLength: 400 },
                ],
            },
            {
                name: 'unban', description: 'Débannir un utilisateur', type: Option.Subcommand,
                options: [
                    { name: 'userid', description: 'L\'ID de l\'utilisateur', type: Option.String, required: true, single: true },
                ],
            },
            {
                name: 'kick', description: 'Expulser un membre', type: Option.Subcommand,
                options: [
                    { name: 'membre', description: 'Le membre', type: Option.User, required: true },
                    { name: 'raison', description: 'La raison', type: Option.String, maxLength: 400 },
                ],
            },
            {
                name: 'mute', description: 'Mettre en timeout un membre', type: Option.Subcommand,
                options: [
                    { name: 'membre', description: 'Le membre', type: Option.User, required: true },
                    { name: 'minutes', description: 'Durée en minutes', type: Option.Integer, required: true, minValue: 1, maxValue: 40320 },
                    { name: 'raison', description: 'La raison', type: Option.String, maxLength: 400 },
                ],
            },
            {
                name: 'unmute', description: 'Retirer le timeout d\'un membre', type: Option.Subcommand,
                options: [
                    { name: 'membre', description: 'Le membre', type: Option.User, required: true },
                ],
            },
            {
                name: 'muteall', description: 'Mettre en sourdine tout un salon vocal', type: Option.Subcommand,
                options: [
                    { name: 'salon', description: 'Salon vocal', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildVoice] },
                ],
            },
            {
                name: 'unmuteall', description: 'Enlever la sourdine de tout un salon vocal', type: Option.Subcommand,
                options: [
                    { name: 'salon', description: 'Salon vocal', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildVoice] },
                ],
            },
            {
                name: 'warn', description: 'Avertir un membre', type: Option.Subcommand,
                options: [
                    { name: 'membre', description: 'Le membre', type: Option.User, required: true },
                    { name: 'raison', description: 'La raison', type: Option.String, required: true, maxLength: 400 },
                ],
            },
            {
                name: 'warnings', description: 'Voir les avertissements d\'un membre', type: Option.Subcommand,
                options: [
                    { name: 'membre', description: 'Le membre', type: Option.User, required: true },
                ],
            },
            {
                name: 'clearwarnings', description: 'Effacer tous les warns d\'un membre', type: Option.Subcommand,
                options: [
                    { name: 'membre', description: 'Le membre', type: Option.User, required: true },
                ],
            },
            {
                name: 'sanctions', description: 'Voir l\'historique complet des sanctions d\'un membre', type: Option.Subcommand,
                options: [
                    { name: 'membre', description: 'Le membre', type: Option.User, required: true },
                ],
            },
            {
                name: 'cas', description: 'Voir un cas de modération par son numéro', type: Option.Subcommand,
                options: [
                    { name: 'numero', description: 'Le numéro du cas (affiché dans les logs et les sanctions)', type: Option.Integer, required: true, minValue: 1 },
                ],
            },
            { name: 'lock', description: 'Bloquer l\'envoi de messages pour @everyone dans ce salon', type: Option.Subcommand },
            { name: 'unlock', description: 'Débloquer l\'envoi de messages pour @everyone dans ce salon', type: Option.Subcommand },
            { name: 'lockall', description: 'Verrouiller TOUS les salons textuels du serveur', type: Option.Subcommand },
            { name: 'unlockall', description: 'Déverrouiller TOUS les salons textuels du serveur', type: Option.Subcommand },
            {
                name: 'clear', description: 'Supprimer des messages', type: Option.Subcommand,
                options: [
                    { name: 'nombre', description: 'Nombre (vide = 100)', type: Option.Integer, minValue: 1, maxValue: 100 },
                    { name: 'membre', description: 'Supprimer uniquement les messages de ce membre', type: Option.User },
                ],
            },
        ],
    },
    {
        name: 'setlog', description: 'Définir le salon de logs de modération',
        options: [
            { name: 'salon', description: 'Salon textuel', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildText] },
        ],
    },
    {
        name: 'setdashboard', description: 'Définir le salon du tableau de bord automatique',
        options: [
            { name: 'salon', description: 'Salon textuel (vide = désactiver)', type: Option.Channel, channelTypes: [ChannelType.GuildText] },
        ],
    },
    { name: 'status', description: 'Voir l\'état en temps réel du bot et de ses fonctionnalités' },
    {
        name: 'twitch', description: 'Gérer les alertes Twitch',
        options: [
            { name: 'dashboard', description: 'Ouvrir le dashboard interactif de configuration', type: Option.Subcommand },
            {
                name: 'configurer', description: 'Configuration rapide en une commande', type: Option.Subcommand,
                options: [
                    { name: 'salon', description: 'Salon où envoyer l\'alerte', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildText] },
                    { name: 'streamer', description: 'Pseudo Twitch à surveiller (ex: ninja)', type: Option.String, required: true, maxLength: 50, single: true },
                    { name: 'ping', description: 'Qui mentionner ?', type: Option.String, choices: [{ name: '@everyone', value: 'everyone' }, { name: '@here', value: 'here' }, { name: 'Aucun', value: 'none' }] },
                ],
            },
            { name: 'statut', description: 'Voir la configuration actuelle des alertes Twitch', type: Option.Subcommand },
            { name: 'desactiver', description: 'Désactiver les annonces automatiques Twitch', type: Option.Subcommand },
        ],
    },
    { name: 'youtube-set', description: 'Ouvrir le dashboard de configuration des alertes de live YouTube' },
    {
        name: 'setpro', description: 'Activer/désactiver la version Pro sur ce serveur (en message privé : sur le serveur dont tu donnes l\'identifiant)',
        options: [
            { name: 'activer', description: 'Activer la version Pro ?', type: Option.Boolean, required: true },
            { name: 'serveur', description: 'Identifiant du serveur (obligatoire en message privé, vide = ce serveur)', type: Option.String, single: true },
        ],
    },
    {
        name: 'dashboard', description: 'Obtenir un code pour te connecter au tableau de bord web (à écrire en message privé)',
    },
    {
        name: 'testbackup', description: 'Tester la copie complète du site du tableau de bord vers le bot (propriétaire du bot)',
        options: [
            {
                name: 'site', description: 'Le bot propose une copie au site, la reçoit et la vérifie (puis la supprime)', type: Option.Subcommand,
                options: [
                    { name: 'garder', description: 'Garder la copie de test sur le bot au lieu de la supprimer', type: Option.Boolean, namedOnly: true },
                    { name: 'tout', description: 'Accepter de copier un site de plus de 100 Mo', type: Option.Boolean, namedOnly: true },
                    { name: 'nettoyer', description: 'Supprimer VRAIMENT du site les fichiers copiés et vérifiés (sinon : simulation). La copie est alors gardée.', type: Option.Boolean, namedOnly: true },
                ],
            },
        ],
    },
    {
        name: 'partenariat', description: 'Annoncer un partenariat avec un autre serveur',
        options: [
            { name: 'avec', description: 'Représentant du serveur partenaire', type: Option.User },
            { name: 'mention', description: 'Rôle à mentionner (optionnel)', type: Option.Role },
            { name: 'image', description: 'Image/bannière du partenariat : à joindre au message (optionnel)', type: Option.Attachment },
            { name: 'salon', description: 'Salon où poster l\'annonce (vide = ce salon)', type: Option.Channel, channelTypes: [ChannelType.GuildText, ChannelType.GuildNews] },
            { name: 'message', description: 'Texte de l\'annonce (markdown et sauts de ligne acceptés)', type: Option.String, maxLength: 2000 },
        ],
    },
    {
        name: 'setstartup', description: 'Définir le salon du message de démarrage',
        options: [
            { name: 'salon', description: 'Salon textuel', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildText] },
        ],
    },
    {
        name: 'prefixe', description: 'Voir ou changer le préfixe des commandes du serveur (sans argument : affiche le préfixe actuel)',
        options: [
            { name: 'nouveau', description: 'Nouveau préfixe (1 à 5 caractères, finissant par un symbole) ou "reset" pour le défaut', type: Option.String, maxLength: 20 },
        ],
    },
    {
        name: 'panneau', description: 'Afficher le panneau de configuration et le guide complet du bot',
        options: [
            { name: 'salon', description: 'Salon où publier le panneau (vide = ce salon)', type: Option.Channel, channelTypes: [ChannelType.GuildText] },
        ],
    },
    {
        name: 'permall', description: 'Autoriser un rôle à utiliser TOUTES les commandes du bot (sans rôle : voir la liste)',
        options: [
            { name: 'role', description: 'Le rôle à autoriser (mention ou identifiant)', type: Option.Role },
        ],
    },
    {
        name: 'unpermall', description: 'Retirer à un rôle l\'accès à toutes les commandes du bot',
        options: [
            { name: 'role', description: 'Le rôle à retirer (mention ou identifiant)', type: Option.Role, required: true },
        ],
    },
    {
        name: 'move', description: 'Déplacer tous les membres d\'un vocal vers un autre',
        options: [
            { name: 'source', description: 'Salon source', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildVoice] },
            { name: 'destination', description: 'Salon destination', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildVoice] },
        ],
    },
    {
        name: 'temprole', description: 'Donner un rôle temporaire à un membre',
        options: [
            { name: 'membre', description: 'Le membre', type: Option.User, required: true },
            { name: 'role', description: 'Le rôle', type: Option.Role, required: true },
            { name: 'heures', description: 'Durée en heures (0 si tu ne veux que des minutes)', type: Option.Integer, required: true, minValue: 0, maxValue: 720 },
            { name: 'minutes', description: 'Minutes en plus des heures (0 à 59)', type: Option.Integer, minValue: 0, maxValue: 59 },
        ],
    },
    {
        name: 'rolemenu', description: 'Créer un menu déroulant pour choisir des rôles',
        options: [
            { name: 'salon', description: 'Salon cible', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildText] },
            { name: 'titre', description: 'Titre du message (entre guillemets s\'il contient des espaces)', type: Option.String, required: true, maxLength: 256 },
            { name: 'roles', description: 'Rôles à proposer : mentions ou identifiants (ex: @Role1 @Role2)', type: Option.String, required: true },
        ],
    },
    { name: 'reactionrole', description: 'Ouvrir le dashboard de gestion des rôles par réaction' },
    {
        name: 'reglement', description: 'Règlement du serveur avec bouton « Accepter » (texte modifiable)',
        options: [
            {
                name: 'publier', description: 'Publier le règlement avec son bouton « Accepter le règlement »', type: Option.Subcommand,
                options: [
                    { name: 'salon', description: 'Salon où publier (vide = ce salon)', type: Option.Channel, channelTypes: [ChannelType.GuildText, ChannelType.GuildNews] },
                ],
            },
            { name: 'editer', description: 'Modifier le titre, le texte et le bouton du règlement (formulaire)', type: Option.Subcommand },
            {
                name: 'role', description: 'Rôle donné aux membres qui acceptent (sans argument : voir le rôle actuel)', type: Option.Subcommand,
                options: [
                    { name: 'role', description: 'Rôle à donner à l\'acceptation', type: Option.Role },
                    { name: 'retirer', description: 'Oui : ne plus donner de rôle à l\'acceptation', type: Option.Boolean, namedOnly: true },
                ],
            },
        ],
    },
    {
        name: 'bugreport', description: 'Signaler un bug du bot en MP aux admins',
        options: [
            { name: 'description', description: 'Décris le bug en détail', type: Option.String, required: true, maxLength: 1000 },
            { name: 'commande', description: 'La commande concernée (ex: k!giveaway)', type: Option.String, maxLength: 100, namedOnly: true },
        ],
    },
    {
        name: 'donnees', description: 'Tes données personnelles : les voir, les exporter, les supprimer',
        options: [
            { name: 'voir', description: 'Ce que le bot garde sur toi et les liens utiles', type: Option.Subcommand },
            { name: 'exporter', description: 'Recevoir une copie de tes données (fichier JSON)', type: Option.Subcommand },
            { name: 'supprimer', description: 'Supprimer tes données sur tous les serveurs (avec confirmation)', type: Option.Subcommand },
            { name: 'refuser', description: 'Ne plus être compté : messages, temps en vocal, niveaux', type: Option.Subcommand },
            { name: 'accepter', description: 'Être compté de nouveau', type: Option.Subcommand },
        ],
    },
    {
        name: 'setbugreport', description: 'Définir le salon de réception des bug reports',
        options: [
            { name: 'salon', description: 'Salon textuel', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildText] },
        ],
    },
    {
        name: 'addpalier', description: 'Ajouter un palier à la Route de l\'Infini',
        options: [
            { name: 'objectif', description: 'Chiffre à atteindre dans le compteur (ex: 100)', type: Option.Integer, required: true, minValue: 1 },
            { name: 'titre', description: 'Titre/badge débloqué (ex: Enflammé)', type: Option.String, required: true, maxLength: 100 },
            { name: 'pieces', description: 'Pièces offertes à l\'atteinte du palier', type: Option.Integer, required: true, minValue: 0 },
            { name: 'description', description: 'Courte description du palier (ex: Rien ne t\'arrête !)', type: Option.String, maxLength: 200 },
        ],
    },
    {
        name: 'removepalier', description: 'Supprimer un palier par son objectif',
        options: [
            { name: 'objectif', description: 'L\'objectif du palier à supprimer (ex: 100)', type: Option.Integer, required: true },
        ],
    },
    { name: 'paliers', description: 'Voir tous les paliers configurés de la Route de l\'Infini' },
    {
        name: 'viewserv', description: 'Voir tous les serveurs du bot (liste seulement : le bot ne crée aucune invitation)',
    },
    {
        name: 'interserveur', description: 'Chat inter-serveurs entre plusieurs salons',
        options: [
            { name: 'generer', description: 'Créer une nouvelle fréquence depuis ce salon', type: Option.Subcommand },
            {
                name: 'lier', description: 'Lier ce salon à une fréquence existante', type: Option.Subcommand,
                options: [
                    { name: 'frequence', description: 'Code de la fréquence (ex: #ab12cd34ef)', type: Option.String, required: true, single: true },
                ],
            },
            {
                name: 'gerer', description: 'Gérer la fréquence liée à ce salon', type: Option.Subcommand,
                options: [
                    { name: 'action', description: 'Action à effectuer', type: Option.String, required: true, choices: [{ name: 'Voir les infos', value: 'voir' }, { name: 'Renommer', value: 'renommer' }, { name: 'Verrouiller (empêcher les nouvelles liaisons)', value: 'verrouiller' }, { name: 'Déverrouiller', value: 'deverrouiller' }, { name: 'Délier ce salon', value: 'delier' }, { name: 'Supprimer toute la fréquence', value: 'supprimer' }] },
                    { name: 'valeur', description: 'Nouveau nom (uniquement pour "Renommer")', type: Option.String, maxLength: 50 },
                ],
            },
        ],
    },
    {
        name: 'setembedcolor', description: 'Définir une couleur personnalisée pour les embeds du bot',
        options: [
            { name: 'couleur', description: 'Code hex (ex: #5865F2) ou "reset"', type: Option.String, required: true, single: true },
        ],
    },
    {
        name: 'setwelcome', description: 'Configurer le message de bienvenue',
        options: [
            { name: 'salon', description: 'Salon de bienvenue (vide = désactiver)', type: Option.Channel, channelTypes: [ChannelType.GuildText] },
            { name: 'message', description: 'Message perso : {user} {server} {membercount}', type: Option.String, maxLength: 1500 },
        ],
    },
    {
        name: 'setgoodbye', description: 'Configurer le message d\'au revoir',
        options: [
            { name: 'salon', description: 'Salon d\'au revoir (vide = désactiver)', type: Option.Channel, channelTypes: [ChannelType.GuildText] },
            { name: 'message', description: 'Message perso : {user} {username} {server} {membercount}', type: Option.String, maxLength: 1500 },
        ],
    },
    {
        name: 'levels', description: 'Activer ou désactiver les niveaux et leurs messages',
        options: [
            { name: 'voir', description: 'Voir l\'état des niveaux', type: Option.Subcommand },
            { name: 'activer', description: 'Activer les niveaux (XP, annonces, récompenses de rôle)', type: Option.Subcommand },
            { name: 'desactiver', description: 'Désactiver les niveaux : plus d\'XP, d\'annonces ni de récompenses (XP déjà gagnés gardés)', type: Option.Subcommand },
            {
                name: 'messages', description: 'Annoncer (ou non) les montées de niveau dans le salon', type: Option.Subcommand,
                options: [{ name: 'actif', description: 'oui = annoncer, non = silencieux (les niveaux continuent)', type: Option.Boolean, required: true }],
            },
            {
                name: 'vocal', description: 'XP en vocal : oui = actif (1 fois par minute, à plusieurs, ni sourd ni salon AFK)', type: Option.Subcommand,
                options: [{ name: 'actif', description: 'oui = XP en vocal, non = pas d\'XP en vocal', type: Option.Boolean, required: true }],
            },
            {
                name: 'multiplicateur', description: 'XP en plus pour un rôle (ex: 1.5) ; sans valeur = retirer', type: Option.Subcommand,
                options: [
                    { name: 'role', description: 'Le rôle', type: Option.Role, required: true },
                    { name: 'valeur', description: 'Multiplicateur de 1.1 à 5 (vide = retirer)', type: Option.Number, minValue: 1, maxValue: 5 },
                ],
            },
            {
                name: 'sansxp_salon', description: 'Salon ou catégorie sans XP (relancer la commande = le remettre)', type: Option.Subcommand,
                options: [{ name: 'salon', description: 'Le salon ou la catégorie', type: Option.Channel, required: true }],
            },
            {
                name: 'sansxp_role', description: 'Rôle qui ne gagne pas d\'XP (relancer la commande = le remettre)', type: Option.Subcommand,
                options: [{ name: 'role', description: 'Le rôle', type: Option.Role, required: true }],
            },
        ],
    },
    {
        name: 'leaderboard', description: 'Classement des niveaux du serveur (top 10 et ta place)',
    },
    {
        name: 'vocal', description: 'Créer des vocaux temporaires avec un panneau de contrôle',
        options: [
            {
                name: 'config', description: 'Choisir le vocal de création ou afficher les réglages', type: Option.Subcommand,
                options: [
                    { name: 'salon', description: 'Vocal permanent à rejoindre pour créer un salon', type: Option.Channel, channelTypes: [ChannelType.GuildVoice] },
                    { name: 'categorie', description: 'Catégorie des nouveaux vocaux (optionnelle)', type: Option.Channel, channelTypes: [ChannelType.GuildCategory] },
                ],
            },
            { name: 'panneau', description: 'Rouvrir le panneau dans le chat de ton vocal', type: Option.Subcommand },
            { name: 'desactiver', description: 'Désactiver la création de vocaux temporaires', type: Option.Subcommand },
            {
                name: 'modele', description: 'Pro : modèle de nom des vocaux, {pseudo} = nom du membre (sans texte : retirer)', type: Option.Subcommand,
                options: [
                    { name: 'texte', description: 'Ex : Salon de {pseudo}', type: Option.String, maxLength: 60 },
                    { name: 'salon', description: 'Salon de création concerné (défaut : le principal)', type: Option.Channel, channelTypes: [ChannelType.GuildVoice], namedOnly: true },
                ],
            },
            {
                name: 'places', description: 'Pro : nombre de places par défaut des nouveaux vocaux (0 = illimité)', type: Option.Subcommand,
                options: [
                    { name: 'nombre', description: 'De 0 à 99', type: Option.Integer, required: true, minValue: 0, maxValue: 99 },
                    { name: 'salon', description: 'Salon de création concerné (défaut : le principal)', type: Option.Channel, channelTypes: [ChannelType.GuildVoice], namedOnly: true },
                ],
            },
            {
                name: 'role', description: 'Pro : seuls les membres avec ce rôle peuvent créer un vocal (sans rôle : tout le monde)', type: Option.Subcommand,
                options: [
                    { name: 'role', description: 'Le rôle', type: Option.Role },
                    { name: 'salon', description: 'Salon de création concerné (défaut : le principal)', type: Option.Channel, channelTypes: [ChannelType.GuildVoice], namedOnly: true },
                ],
            },
            {
                name: 'ajouter', description: 'Pro : ajouter un salon de création supplémentaire (5 au plus)', type: Option.Subcommand,
                options: [
                    { name: 'salon', description: 'Vocal permanent à rejoindre pour créer un salon', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildVoice] },
                    { name: 'categorie', description: 'Catégorie des nouveaux vocaux (optionnelle)', type: Option.Channel, channelTypes: [ChannelType.GuildCategory] },
                ],
            },
            {
                name: 'retirer', description: 'Retirer un salon de création supplémentaire', type: Option.Subcommand,
                options: [{ name: 'salon', description: 'Le salon de création à retirer', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildVoice] }],
            },
        ],
    },
    {
        name: 'diagnostic', description: 'Vérifier les permissions du bot, fonction par fonction',
    },
    {
        name: 'starboard', description: 'Reprendre les messages qui reçoivent des étoiles dans un salon vedette',
        options: [
            { name: 'voir', description: 'Voir les réglages du starboard', type: Option.Subcommand },
            {
                name: 'config', description: 'Choisir le salon et activer le starboard', type: Option.Subcommand,
                options: [
                    { name: 'salon', description: 'Salon où publier les messages à étoiles', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildText] },
                    { name: 'seuil', description: 'Étoiles nécessaires (1 à 20, défaut : inchangé)', type: Option.Integer, minValue: 1, maxValue: 20 },
                ],
            },
            { name: 'desactiver', description: 'Désactiver le starboard', type: Option.Subcommand },
        ],
    },
    {
        name: 'invitations', description: 'Savoir qui a invité les nouveaux membres',
        options: [
            { name: 'classement', description: 'Classement des membres qui ont le plus invité', type: Option.Subcommand },
            {
                name: 'activer', description: 'Activer le suivi des invitations', type: Option.Subcommand,
                options: [{ name: 'salon', description: 'Salon où annoncer chaque arrivée (facultatif)', type: Option.Channel, channelTypes: [ChannelType.GuildText] }],
            },
            { name: 'desactiver', description: 'Désactiver le suivi des invitations', type: Option.Subcommand },
        ],
    },
    {
        name: 'journal', description: 'Journal avancé : messages modifiés ou supprimés, vocal, rôles',
        options: [
            { name: 'voir', description: 'Voir les réglages du journal', type: Option.Subcommand },
            {
                name: 'salon', description: 'Choisir le salon du journal (sans salon : désactiver)', type: Option.Subcommand,
                options: [{ name: 'salon', description: 'Salon du journal', type: Option.Channel, channelTypes: [ChannelType.GuildText] }],
            },
            {
                name: 'type', description: 'Activer ou couper un type d\'événement', type: Option.Subcommand,
                options: [
                    { name: 'type', description: 'messages, voix ou roles', type: Option.String, required: true, single: true, choices: [{ name: 'messages', value: 'messages' }, { name: 'voix', value: 'voix' }, { name: 'roles', value: 'roles' }] },
                    { name: 'actif', description: 'oui = enregistrer, non = couper', type: Option.Boolean, required: true },
                ],
            },
        ],
    },
    {
        name: 'antiabus', description: 'Anti-abus : trop de mentions, de majuscules ou d\'emojis, mentions fantômes',
        options: [
            { name: 'voir', description: 'Voir les réglages', type: Option.Subcommand },
            {
                name: 'mentions', description: 'Limiter les mentions par message', type: Option.Subcommand,
                options: [
                    { name: 'actif', description: 'oui ou non', type: Option.Boolean, required: true },
                    { name: 'maximum', description: 'Mentions maximum (2 à 50)', type: Option.Integer, minValue: 2, maxValue: 50 },
                ],
            },
            {
                name: 'majuscules', description: 'Limiter les messages en majuscules', type: Option.Subcommand,
                options: [
                    { name: 'actif', description: 'oui ou non', type: Option.Boolean, required: true },
                    { name: 'pourcentage', description: 'Pourcentage de majuscules maximum (50 à 100)', type: Option.Integer, minValue: 50, maxValue: 100 },
                ],
            },
            {
                name: 'emojis', description: 'Limiter les emojis par message', type: Option.Subcommand,
                options: [
                    { name: 'actif', description: 'oui ou non', type: Option.Boolean, required: true },
                    { name: 'maximum', description: 'Emojis maximum (3 à 50)', type: Option.Integer, minValue: 3, maxValue: 50 },
                ],
            },
            {
                name: 'ghostping', description: 'Signaler les mentions fantômes', type: Option.Subcommand,
                options: [{ name: 'actif', description: 'oui ou non', type: Option.Boolean, required: true }],
            },
        ],
    },
    {
        name: 'ticket', description: 'Tickets d\'aide : salons privés entre un membre et le staff',
        options: [
            {
                name: 'config', description: 'Régler les tickets (sans option : voir les réglages)', type: Option.Subcommand,
                options: [
                    { name: 'categorie', description: 'Catégorie où créer les tickets', type: Option.Channel, channelTypes: [ChannelType.GuildCategory] },
                    { name: 'role', description: 'Rôle du staff qui gère les tickets', type: Option.Role },
                    { name: 'journal', description: 'Salon où envoyer la transcription à la fermeture', type: Option.Channel, channelTypes: [ChannelType.GuildText] },
                    { name: 'maximum', description: 'Tickets ouverts en même temps par membre (1 à 5)', type: Option.Integer, minValue: 1, maxValue: 5, namedOnly: true },
                ],
            },
            {
                name: 'panneau', description: 'Publier le message avec le bouton « Ouvrir un ticket »', type: Option.Subcommand,
                options: [{ name: 'salon', description: 'Salon cible (défaut : salon actuel)', type: Option.Channel, channelTypes: [ChannelType.GuildText] }],
            },
            { name: 'fermer', description: 'Fermer le ticket de ce salon', type: Option.Subcommand },
            {
                name: 'ajouter', description: 'Ajouter un membre au ticket de ce salon', type: Option.Subcommand,
                options: [{ name: 'membre', description: 'Le membre à ajouter', type: Option.User, required: true }],
            },
            {
                name: 'retirer', description: 'Retirer un membre du ticket de ce salon', type: Option.Subcommand,
                options: [{ name: 'membre', description: 'Le membre à retirer', type: Option.User, required: true }],
            },
        ],
    },
    {
        name: 'verification', description: 'Vérifier les nouveaux membres avant de leur donner accès au serveur',
        options: [
            { name: 'voir', description: 'Voir les réglages de la vérification', type: Option.Subcommand },
            {
                name: 'config', description: 'Régler et activer la vérification', type: Option.Subcommand,
                options: [
                    { name: 'role', description: 'Rôle donné une fois le membre vérifié', type: Option.Role, required: true },
                    { name: 'mode', description: 'bouton = un clic, question = répondre, captcha = recopier un code en image', type: Option.String, choices: [{ name: 'bouton', value: 'bouton' }, { name: 'question', value: 'question' }, { name: 'captcha', value: 'captcha' }], single: true },
                    { name: 'age', description: 'Âge minimum du compte Discord en jours (0 = aucun)', type: Option.Integer, minValue: 0, maxValue: 365, namedOnly: true },
                    { name: 'expulsion', description: 'Expulser les non vérifiés après X heures (0 = jamais)', type: Option.Integer, minValue: 0, maxValue: 720, namedOnly: true },
                ],
            },
            {
                name: 'question', description: 'Définir la question et la réponse (mode question)', type: Option.Subcommand,
                options: [
                    { name: 'texte', description: 'La question (entre guillemets si elle contient des espaces)', type: Option.String, required: true, maxLength: 45 },
                    { name: 'reponse', description: 'La bonne réponse (sans accent ni majuscule : ça ne compte pas)', type: Option.String, required: true, maxLength: 100 },
                ],
            },
            {
                name: 'panneau', description: 'Publier le message avec le bouton « Me vérifier »', type: Option.Subcommand,
                options: [{ name: 'salon', description: 'Salon cible (défaut : salon actuel)', type: Option.Channel, channelTypes: [ChannelType.GuildText] }],
            },
            { name: 'desactiver', description: 'Désactiver la vérification', type: Option.Subcommand },
            {
                name: 'installer', description: 'Sans le rôle de vérification : plus aucun accès (sauf le salon de vérification)', type: Option.Subcommand,
                options: [{ name: 'salon', description: 'Salon de vérification (défaut : salon actuel)', type: Option.Channel, channelTypes: [ChannelType.GuildText] }],
            },
            { name: 'membres', description: 'Donner le rôle de vérification à tous les membres actuels (à faire avant d\'installer)', type: Option.Subcommand },
            { name: 'desinstaller', description: 'Annuler l\'installation : tout le monde revoit les salons', type: Option.Subcommand },
        ],
    },
    {
        name: 'setlevelrole', description: 'Attribuer un rôle à un niveau de discussion',
        options: [
            { name: 'niveau', description: 'Niveau requis', type: Option.Integer, required: true, minValue: 1 },
            { name: 'role', description: 'Rôle à donner (vide = retirer la récompense de ce niveau)', type: Option.Role },
        ],
    },
    {
        name: 'setantiraid', description: 'Configurer la protection anti-raid',
        options: [
            { name: 'activer', description: 'Activer la protection ?', type: Option.Boolean, required: true },
            { name: 'seuil', description: 'Nombre d\'arrivées suspectes (défaut : 5)', type: Option.Integer, minValue: 2, maxValue: 50 },
            { name: 'fenetre', description: 'Fenêtre de détection en secondes (défaut : 10)', type: Option.Integer, minValue: 3, maxValue: 120 },
            { name: 'duree', description: 'Durée du verrouillage en minutes (défaut : 10)', type: Option.Integer, minValue: 1, maxValue: 1440 },
        ],
    },
    {
        name: 'keyword', description: 'Gérer les mots interdits de l\'auto-modération',
        options: [
            {
                name: 'ajouter', description: 'Ajouter un mot interdit', type: Option.Subcommand,
                options: [
                    { name: 'mot', description: 'Mot ou expression interdite', type: Option.String, required: true, maxLength: 100 },
                ],
            },
            {
                name: 'retirer', description: 'Retirer un mot interdit', type: Option.Subcommand,
                options: [
                    { name: 'mot', description: 'Mot ou expression à retirer', type: Option.String, required: true, maxLength: 100 },
                ],
            },
            { name: 'liste', description: 'Voir la liste des mots interdits', type: Option.Subcommand },
        ],
    },
    {
        name: 'schedule', description: 'Gérer les messages programmés',
        options: [
            {
                name: 'creer', description: 'Programmer un nouveau message répété', type: Option.Subcommand,
                options: [
                    { name: 'salon', description: 'Salon où poster', type: Option.Channel, required: true, channelTypes: [ChannelType.GuildText, ChannelType.GuildNews] },
                    { name: 'intervalle_minutes', description: 'Répéter toutes les X minutes', type: Option.Integer, required: true, minValue: 5 },
                    { name: 'message', description: 'Contenu du message', type: Option.String, required: true, maxLength: 1900 },
                ],
            },
            { name: 'liste', description: 'Voir les messages programmés actifs', type: Option.Subcommand },
            {
                name: 'supprimer', description: 'Supprimer un message programmé', type: Option.Subcommand,
                options: [
                    { name: 'id', description: 'Numéro affiché par k!schedule liste', type: Option.Integer, required: true, minValue: 1 },
                ],
            },
        ],
    },
    {
        name: 'modlogs', description: 'Rechercher dans les logs de modération',
        options: [
            { name: 'membre', description: 'Filtrer par membre (vide = tout afficher)', type: Option.User },
        ],
    },
    {
        name: 'config', description: 'Exporter/importer la configuration du bot pour ce serveur',
        options: [
            { name: 'exporter', description: 'Télécharger la configuration actuelle en JSON', type: Option.Subcommand },
            {
                name: 'importer', description: 'Restaurer une configuration exportée', type: Option.Subcommand,
                options: [
                    { name: 'fichier', description: 'Fichier .json exporté via k!config exporter', type: Option.Attachment, required: true },
                ],
            },
        ],
    },
    {
        name: 'escalade', description: 'Sanctions graduées : sanction automatique selon le nombre d\'avertissements',
        options: [
            { name: 'voir', description: 'Voir les paliers et l\'expiration des avertissements', type: Option.Subcommand },
            {
                name: 'ajouter', description: 'Ajouter un palier', type: Option.Subcommand,
                options: [
                    { name: 'avertissements', description: 'Nombre d\'avertissements actifs qui déclenche la sanction', type: Option.Integer, required: true, minValue: 1, maxValue: 50 },
                    { name: 'action', description: 'Sanction automatique', type: Option.String, required: true, choices: [{ name: 'Timeout', value: 'mute' }, { name: 'Expulsion', value: 'kick' }, { name: 'Bannissement', value: 'ban' }] },
                    { name: 'minutes', description: 'Durée du timeout en minutes (défaut : 60)', type: Option.Integer, minValue: 1, maxValue: 40320 },
                ],
            },
            {
                name: 'retirer', description: 'Retirer un palier', type: Option.Subcommand,
                options: [{ name: 'avertissements', description: 'Le palier à retirer (son nombre d\'avertissements)', type: Option.Integer, required: true, minValue: 1, maxValue: 50 }],
            },
            {
                name: 'expiration', description: 'Durée de validité des avertissements (0 = jamais)', type: Option.Subcommand,
                options: [{ name: 'jours', description: 'Nombre de jours (0 à 365)', type: Option.Integer, required: true, minValue: 0, maxValue: 365 }],
            },
            { name: 'vider', description: 'Retirer tous les paliers', type: Option.Subcommand },
        ],
    },
    {
        name: 'audit', description: 'Journal d\'audit : qui a changé quoi dans la configuration',
        options: [
            { name: 'membre', description: 'Voir seulement les changements de ce membre', type: Option.User },
            { name: 'nombre', description: 'Nombre de lignes (défaut : 15)', type: Option.Integer, minValue: 1, maxValue: 25 },
        ],
    },
    {
        name: 'antispam', description: 'Configurer la protection anti-spam et anti-flood',
        options: [
            { name: 'activer', description: 'Activer la protection anti-spam/flood', type: Option.Subcommand },
            { name: 'desactiver', description: 'Désactiver la protection anti-spam/flood', type: Option.Subcommand },
            { name: 'statut', description: 'Voir le statut actuel de la protection', type: Option.Subcommand },
        ],
    },
];

module.exports = { commandDefinitions };
