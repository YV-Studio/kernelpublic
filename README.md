# Kernel

Bot Discord de modération et de gestion de communauté, écrit avec [discord.js](https://discord.js.org) v14.

## Fonctionnalités

- **Modération** : ban, kick, timeout, avertissements, historique des sanctions, verrouillage de salons, suppression de messages, filtre de mots et de liens, anti-spam, mode `depop` (salons invisibles avec restauration exacte des permissions).
- **Pro** (activé par serveur avec `k!setpro`) : anti-raid, auto-modération par mots-clés, messages de bienvenue et d'au revoir, niveaux, alertes Twitch et YouTube, interserveur, messages programmés, export et import de configuration.
- **Communauté** : sondages, giveaways et suggestions par boutons, confessions anonymes, anniversaires, rappels, rôles par boutons, menus ou réactions, rôles temporaires.
- **Suivi** : tableau de bord automatique, compteurs de salons (objectif de membres, membres en vocal), statistiques par membre.
- **Économie** : pièces, bonus quotidien et Route de l'Infini (compteur collaboratif avec paliers).

Toutes les commandes s'écrivent dans un salon avec le préfixe `k!` (le bot n'utilise plus de commandes slash). Le préfixe se change par serveur avec `k!prefixe <nouveau>` (`k!prefixe reset` revient à `k!`) ; mentionner le bot (`@Kernel help`) fonctionne toujours, même si le préfixe est oublié. `k!help` affiche le manuel : une ligne par catégorie avec son nombre de commandes, un menu pour ouvrir chaque catégorie, et pour chaque commande sa syntaxe, ses arguments et la permission requise. `k!help <commande>` détaille une seule commande.

## Données personnelles

`k!donnees` permet à chacun de voir, exporter ou supprimer ses données, et de refuser le suivi de son activité. Les pages légales sont à publier par toi (`LEGAL_SITE_URL`).

## Écrire une commande

```
!moderation ban @membre insultes répétées      !ban @membre insultes répétées   (raccourci)
!rappel 30 sortir le pain du four
!giveaway start 2h #annonces Carte cadeau gagnants:2
!sondage creer "Quelle pizza ?" Margherita, Reine, 4 fromages duree:60
```

- Les arguments se lisent dans l'ordre indiqué par `k!help`. Le **dernier texte** d'une commande prend tout le reste du message, sauts de ligne compris.
- Un texte placé avant la fin (titre, question) s'entoure de guillemets s'il contient des espaces.
- Une option peut s'écrire `nom:valeur` à n'importe quelle place ; certaines options facultatives ne s'écrivent que comme cela (`duree:60`, `gagnants:2`).
- Les mentions (`@membre`, `@role`, `#salon`) et les identifiants sont acceptés. Une pièce jointe au message remplace les options de fichier (`k!config importer`, image de `k!partenariat`).
- Les sous-commandes de `k!moderation` ont un raccourci : `k!ban`, `k!kick`, `k!mute`, `k!warn`, `k!clear`...
- Une réponse qui était privée avec les commandes slash (liste des mots interdits, historique d'un membre, export de configuration, `k!viewserv`) est envoyée en **message privé**. Les panneaux de configuration (`k!youtube-set`, `k!reactionrole`, `k!twitch dashboard`) et le panneau de `k!confession` se suppriment seuls après quelques minutes.

## Installation

**Remplis d'abord les cases de [A-REMPLIR.md](A-REMPLIR.md).**

Prérequis : Node.js 18.17 ou plus récent.

```bash
npm install
mkdir -p agarder
cp .env.example agarder/.env     # puis renseigner TOKEN au minimum
npm start
```

Dans le [portail développeur Discord](https://discord.com/developers/applications), activer les deux intents privilégiés **Server Members Intent** et **Message Content Intent**. Le bot ne lit les commandes que dans les messages : sans **Message Content Intent**, aucune commande ne fonctionne.

Au démarrage, le bot supprime les anciennes commandes slash encore enregistrées chez Discord.

### Icônes du manuel (émojis d'application)

Le manuel affiche une icône devant chaque catégorie. Les images sont dans `assets/emojis/` : dans le portail développeur, ouvrir **ton application > Emojis > Add Emoji** et importer chaque fichier. Le nom de l'émoji doit être **exactement** celui du fichier, sans l'extension :

`help_info`, `help_moderation`, `help_advanced`, `help_roles`, `help_community`, `help_economy`, `help_alerts`, `help_setup`, `help_support`.

Le bot lit ces émojis au démarrage et les recharge toutes les 5 minutes. Un émoji absent n'empêche rien : la catégorie s'affiche simplement sans icône. Icônes : [Lucide](https://lucide.dev) (licence ISC).

Permissions recommandées pour le bot : gérer les rôles, gérer les salons, gérer les messages, gérer les webhooks, bannir, expulser, modérer les membres, rendre muet, déplacer des membres, ajouter des réactions, envoyer des messages, intégrer des liens. Le rôle du bot doit être placé **au-dessus** des rôles qu'il doit attribuer ou des membres qu'il doit sanctionner.

## Tableau de bord web

Le bot peut se relier à un tableau de bord web. **Le site n'est pas fourni dans ce dépôt** : sans lui, laisse `DASHBOARD_API_URL` et `DASHBOARD_API_SECRET` vides, le reste du bot fonctionne normalement.

C'est le bot qui appelle le site, en `https://` seulement. Chaque requête est signée (HMAC-SHA256 avec un secret partagé), datée et ne marche qu'une fois. Le protocole est dans `src/services/bridge/`. `npm run dashtest` vérifie la liaison sans démarrer le bot.

## Modération

- **Mots interdits** : `k!addword mot` (mot entier), `k!addword mot*` (début), `*mot` (fin), `*mot*` (partout). `k!listwords`, `k!removeword`. Accents et majuscules ne contournent pas le filtre.
- **Liens** : bloqués sauf salons/rôles de `k!linkwhitelist` ; `discord.gg`, `www.` et noms de domaine compris.
- **Anti-spam** : `k!antispam activer`. Un avertissement par série, récidive = timeout 5 puis 30 min.
- **Cas** : chaque sanction a un numéro. `k!cas <numéro>`, `k!sanctions @membre`.
- **Sanctions graduées** : `k!escalade ajouter 3 mute 60`, `k!escalade ajouter 5 kick`, `k!escalade expiration 30`.
- **Audit** : `k!audit` (changements de configuration). Les ban/kick/timeout faits dans Discord entrent dans l'historique ; donne au bot la permission « Voir les logs du serveur » pour connaître leur auteur.

## Autres points à connaître

- **YouTube** : 2 unités de quota par vérification, toutes les 5 minutes (le quota gratuit est de 10 000 par jour). Quota épuisé : pause d'une heure.
- **Confessions** : anonymes pour les membres, mais le bot garde l'auteur (visible du propriétaire du serveur en cas de signalement). Publication après un délai aléatoire de quelques minutes ; liens refusés.
- **k!config exporter / importer** (Pro) : réglages seulement. Les droits d'accès total (`k!permall`), le statut Pro et l'historique ne s'importent jamais.
- **k!bugreport** : salon dédié (`k!setbugreport`) sinon message privé au propriétaire du serveur.

## Propriétaire du bot (onglet « Bot » du tableau de bord)

Seulement la personne dont l'identifiant est `BOT_OWNER_ID`. Elle voit la liste de tous les serveurs du bot (nom, taille, propriétaire, date) mais pas leur contenu, et ne contrôle que les serveurs où elle a elle-même les droits. Elle peut activer ou retirer la version Pro de n'importe quel serveur du bot (seul moyen de la changer, avec `k!setpro`), faire quitter le bot d'un serveur (le propriétaire du serveur est prévenu en message privé), blacklister des serveurs (le bot n'y revient pas) et des membres (plus aucune commande ni bouton). Le bot revérifie lui-même que la demande vient de son propriétaire.

## Niveaux

Avantage Pro : XP en discutant, récompenses de rôle (`k!setlevelrole`), annonces de montée de niveau. `k!levels desactiver` coupe tout (les XP déjà gagnés sont gardés), `k!levels messages non` coupe seulement les annonces. Les deux sont aussi dans l'onglet Paramètres du tableau de bord.

Depuis la 1.18 : `k!leaderboard` (classement), XP en vocal (`k!levels vocal oui`), multiplicateur par rôle (`k!levels multiplicateur`), salons et rôles sans XP (`k!levels sansxp_salon`, `k!levels sansxp_role`).

## Tickets (Pro)

`k!ticket config role:@Staff` (obligatoire), puis `k!ticket panneau` : un bouton « Ouvrir un ticket » crée un salon privé. `k!ticket config journal:#salon` envoie une transcription à la fermeture. Fermeture par bouton (avec confirmation) ou `k!ticket fermer` ; le staff peut faire `k!ticket ajouter` / `k!ticket retirer`.

## Vocaux temporaires

Crée un salon vocal permanent « Créer un vocal ». En tant qu’admin, lance `k!vocal config salon:<#ID_DU_VOCAL>`. Pour utiliser une autre catégorie, ajoute `categorie:ID_DE_LA_CATEGORIE`. La création est disponible sans Pro. `k!vocal desactiver` coupe les nouvelles créations.

Quand un membre rejoint « Créer un vocal », Kernel crée son salon et l’y déplace. Le panneau apparaît dans le chat de ce vocal. Son propriétaire peut le rouvrir avec `k!vocal panneau`. Il peut choisir le mode ouvert, fermé ou privé, gérer les listes blanche et noire, limiter le nombre de places, renommer le salon, changer son statut et limiter le micro, la vidéo ou le soundboard. Le bouton de sauvegarde retient le nom, les places, le mode et les restrictions pour ses prochains vocaux sur ce serveur.

Les administrateurs conservent leur accès Discord. Chaque vocal reprend les permissions du salon de création (pas celles de la catégorie). Les membres de la liste blanche doivent avoir accès au salon de création. La déconnexion groupée demande une confirmation et épargne le propriétaire, la liste blanche et les administrateurs. Le contrôle est transmis à un autre membre présent si le propriétaire part. Le vocal et son chat disparaissent quand le salon est vide.

Kernel a besoin de voir le salon de création, de s’y connecter et de déplacer des membres. Dans la destination, il lui faut aussi les droits de gérer les salons et les rôles, d’envoyer des messages et des liens intégrés, et de lire l’historique. Active la permission « Statut du salon vocal » pour le bouton Statut. Une catégorie dédiée simplifie les permissions.

Depuis Kernel 1.20.0, le panneau Discord affiche l’état du salon. Son menu **Permissions** peut imposer le push-to-talk, verrouiller le chat, bloquer la création d’invitations ou limiter les activités Discord. **Déconnecter un membre** demande une confirmation et s’applique à un membre encore présent, hors administrateurs et liste blanche.

Le contrôleur utilise les emojis d’application existants et les huit icônes dédiées dans `assets/emojis/`. Importe ces fichiers dans **ton application Discord → Emojis**. Garde chaque nom sans `.png`.

- Accès · `voice_open`, `voice_closed`, `voice_private`
- Permissions · `voice_mic`, `voice_video`, `voice_soundboard`
- Actions · `voice_disconnect`, `voice_save`

Redémarre Kernel après l’import. Pour rafraîchir un panneau à la demande, lance `k!vocal panneau` dans le chat du vocal.

Avec Kernel 1.19.1 ou plus récent et Kerneldash 1.1.0, ouvre **Mes vocaux** après connexion avec `k!dashboard` en message privé. Tu peux gérer l’accès, le nom, les places, le statut, les listes et les réglages audio et vidéo du site, même sans droit de gestion du serveur. Pour ajouter une personne aux listes, sélectionne son identifiant parmi les membres présents ou colle son identifiant Discord. Les droits changent dès qu’un autre membre devient propriétaire.

## Vérification des nouveaux membres (Pro)

`k!verification config @Rôle [mode:question] [age:7] [expulsion:24]`, puis `k!verification panneau`. Mode question : `k!verification question "Ta question" réponse` (à écrire dans un salon réservé au staff). Règle les salons : @everyone ne voit que le salon de vérification, le rôle donné voit le reste. L'expulsion des non vérifiés ne vise que les membres arrivés après l'activation.

## Invitations, statistiques et annonces (1.26)

- `k!invitations activer [#salon]` (administrateur) : le bot dit qui a invité chaque nouveau membre. `k!invitations classement` : ouvert à tous, compte seulement les membres encore présents. Le bot a besoin de « Gérer le serveur ».
- Site, vue d'ensemble : arrivées, départs et messages par jour. Ce sont des totaux, sans aucun membre.
- Site, onglet **Annonces** : écris un message, regarde l'aperçu, publie. Il faut avoir le droit d'écrire dans le salon choisi.

## Diagnostic, starboard, journal et anti-abus (1.21)

- `k!diagnostic` : permissions manquantes du bot, fonction par fonction.
- `k!starboard config #salon [seuil]` (Pro) : les messages avec assez d'étoiles sont repris dans le salon.
- `k!journal salon #salon` puis `k!journal type messages|voix|roles oui` (Pro) : messages modifiés ou supprimés, vocal, rôles.
- `k!antiabus mentions|majuscules|emojis|ghostping` (Pro) : supprime les messages abusifs.
- Vocaux (Pro) : `k!vocal modele`, `places`, `role`, `ajouter`, `retirer`.
- Tout cela se règle aussi sur le site, onglet **Fonctions** (les champs viennent du schéma envoyé par le bot : `src/services/settingsSchema.js`). Pour ajouter un réglage au site, il suffit de l'ajouter dans ce schéma.

## Captcha et « sans le rôle, aucun accès » (Pro)

1. `k!verification config @Vérifié mode:captcha age:3 expulsion:24` (rôle placé sous celui du bot).
2. `k!verification panneau` dans le salon de vérification : le bouton « Me vérifier » envoie une image avec un code à recopier.
3. `k!verification membres` : donne le rôle à tous les membres actuels (à faire AVANT l'étape 4).
4. `k!verification installer` : sans le rôle, plus aucun salon n'est visible (sauf le salon de vérification). Annulable avec `k!verification desinstaller`.
Teste d'abord sur un serveur de test : l'installation change les permissions de @everyone.

## Panneau de configuration

Quand le bot arrive sur un serveur, il envoie tout seul un **panneau de configuration** dans le premier salon où il peut écrire : état en direct des réglages obligatoires (permissions du bot, position de son rôle, rôles qui ont accès au bot, salon de logs), menus pour les régler, et un menu « guide complet » (démarrage rapide, accès au bot, manuel de toutes les commandes). `k!panneau` le republie à tout moment.

## Qui peut utiliser quelles commandes

Chaque commande demande une permission Discord (voir `k!help`). Le propriétaire **du serveur** peut aller plus loin avec `k!permall @role` : les membres de ce rôle peuvent alors utiliser **toutes** les commandes du bot. `k!permall` seul affiche la liste, `k!unpermall @role` retire l'accès. Seul le propriétaire du serveur peut gérer cette liste (ni les administrateurs, ni un rôle déjà autorisé, ni le propriétaire du bot). La hiérarchie des rôles reste appliquée : un rôle autorisé ne peut pas sanctionner un membre placé au-dessus de lui.

Le propriétaire du bot (`BOT_OWNER_ID`) n'a aucun passe-droit sur les serveurs : il ne peut utiliser que `k!setpro`, `k!viewserv` (liste des serveurs, sans invitation) et l'onglet « Bot » du tableau de bord.

Les actions de masse (`k!depopall`, `k!lockall`) demandent une confirmation par boutons. Un membre qui envoie plus de 6 commandes en 5 secondes est bloqué 30 secondes (lui seul ; administrateurs et rôles `k!permall` exemptés).

## Configuration (`.env`)

| Variable | Rôle |
| --- | --- |
| `TOKEN` | Token du bot (obligatoire) |
| `BOT_OWNER_ID` | ID Discord du propriétaire du bot (`k!setpro`, `k!viewserv`, onglet « Bot » ; aucun droit sur les serveurs des autres) |
| `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET` | Alertes Twitch (optionnel) |
| `YOUTUBE_API_KEY` | Alertes YouTube (optionnel) |
| `BOT_TIMEZONE` | Fuseau horaire des anniversaires et des dates (défaut `Europe/Paris`) |
| `PORT` | Port du petit serveur de contrôle `/health` (défaut `8000`) |
| `DASHBOARD_API_URL`, `DASHBOARD_API_SECRET` | Liaison avec le tableau de bord web PHP (optionnel, site non fourni) |
| `DISCORD_CLIENT_SECRET` | Bouton « Se connecter avec Discord » du site (optionnel, portail développeur > OAuth2) |
| `DATA_DIR` | Dossier des fichiers à garder (défaut : `agarder/` dans le projet) |

## Données et dossier `agarder/`

**Tout ce qui est à garder lors d'une mise à jour est dans `agarder/`** : `.env`, `guild_data/`, `global_data.json` et `depop_backups/`. Pour mettre à jour, remplace tout le reste du projet et ne touche pas à `agarder/` (les archives de mise à jour n'y contiennent qu'un `LISEZMOI.txt`). Le `.env` de la racine reste accepté si `agarder/.env` n'existe pas.

Les données sont des fichiers JSON : `agarder/guild_data/<id du serveur>.json` (un par serveur), `agarder/global_data.json` (fréquences interserveur) et `agarder/depop_backups/`. Elles contiennent des identifiants et des **jetons de webhooks** : ne les versionnez jamais (le `.gitignore` les exclut).

- Les écritures sont atomiques et regroupées ; elles sont aussi forcées à l'arrêt du processus (`SIGINT`, `SIGTERM`, erreur fatale).
- Un fichier illisible n'est jamais écrasé : il est renommé en `*.corrupt-<date>` et le serveur repart d'une configuration vide.
- Une copie `*.bak` de chaque fichier de serveur est conservée (une par heure au maximum).

Depuis une ancienne version (fichiers à la racine du projet), le bot déplace tout seul `guild_data/`, `global_data.json` et `depop_backups/` dans `agarder/` au premier démarrage, et y copie le `.env` ; rien n'est écrasé ni supprimé. Les champs manquants sont ajoutés automatiquement au premier chargement. `node scripts/cleanup-legacy-data.js` retire les clés des fonctionnalités supprimées (avec copie de sécurité).

## Structure

```
index.js                  point d'entrée
src/
  index.js                démarrage, arrêt propre, gestion des erreurs fatales
  client.js               client Discord (intents, mentions autorisées)
  config.js               constantes (intervalles, limites, chemins)
  commands/               une commande par fichier + registry.js (définitions et syntaxe) + meta.js (catégories et accès du manuel)
  prefix/                 lecture des messages : analyse des arguments, adaptateur de réponses, répartiteur
  events/                 gestionnaires d'événements Discord
  interactions/           boutons, menus et fenêtres modales (sondages, giveaways, pagination du manuel...)
  services/               logique métier (giveaways, sondages, anti-raid, alertes...)
  storage/                persistance JSON (configuration par serveur, données globales)
  utils/                  fonctions partagées (permissions, textes, pièces, minuteurs...)
scripts/
  check.js                vérifications statiques du projet
  cleanup-legacy-data.js  nettoyage des anciennes données
test/                     tests automatisés (analyse des arguments, répartiteur, réponses privées)
assets/emojis/            icônes du manuel et du contrôleur vocal à importer comme émojis d'application
```

Ajouter une commande :

1. déclarer son nom, sa description et ses options dans `src/commands/registry.js` (l'ordre des options est l'ordre d'écriture ; `single` pour un texte d'un seul mot, `namedOnly` pour une option qui ne s'écrit que `nom:valeur`) ;
2. la classer dans `src/commands/meta.js` (catégorie, permission, Pro) : elle apparaît alors automatiquement dans `k!help` ;
3. créer `src/commands/<nom>.js` exportant `{ name, execute(interaction) }`. L'objet `interaction` reproduit `user`, `member`, `guild`, `channel`, `options.get*`, `reply`, `deferReply`, `editReply` et `followUp` ; un indicateur « éphémère » est ignoré dans un salon (voir `src/prefix/behavior.js` pour les réponses envoyées en message privé).

`npm run check` signale tout écart entre le registre, les gestionnaires et le manuel.

## Qualité

```bash
npm run lint     # ESLint
npm run check    # cohérence du registre, de la syntaxe et du manuel, absence d'emoji dans le code
npm test         # tests automatisés (node:test, sans connexion à Discord)
```

## Licence

[MIT](LICENSE), copyright 2026 var0x. Une partie des icônes de `assets/emojis/` vient de [Lucide](https://lucide.dev) (licence ISC).
