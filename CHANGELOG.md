# Changelog

## 1.28.2

- **Journal** : `k!journal salon #salon` suffit. Les messages, le vocal et les rôles s'allument tout seuls si rien n'était allumé (avant, le salon restait vide).

## 1.28.1

- **Vocaux temporaires** : un membre resté coincé dans le salon de création est repris toutes les 5 secondes, même si le bot a redémarré pendant qu'il attendait.

## 1.28.0

- **Sauvegarde du site retirée** : plus de copie vers le bot, plus de nettoyage automatique du site, plus de `k!testbackup`. Le bot ne touche pas aux anciens dossiers `agarder/site_backups/`. L'onglet Bot montre toujours la place prise (site 1.5.1).
- Le message de démarrage (`k!setstartup`) affiche la version du bot et dit si le site est connecté.
- Le message d'erreur fatale affiche la version et le code d'erreur.

## 1.27.0

- Chaque erreur imprévue affiche un **code à 3 chiffres** et sa cause : 1xx Discord (101 = permission manquante), 2xx réseau, 3xx disque, 500 et plus = bug du bot.
- Le code d'un bug désigne le fichier fautif. Pour le traduire : `node src/utils/errorCodes.js 101`, avec la même version du bot.

## 1.26.3

- 37 commandes de plus ont un nom court : `k!fermer` (tickets), `k!publier` (règlement), `k!start`, `k!reroll`, `k!end` (giveaways), `k!classement` (invitations), `k!installer` (vérification)...
- Les noms partagés par plusieurs groupes (`voir`, `activer`, `ajouter`, `config`...) gardent le mot du groupe. Les anciennes formes longues marchent encore.

## 1.26.2

- Les commandes de modération s'affichent sous leur nom court partout : `k!ban`, `k!kick`, `k!mute`, `k!warn`, `k!clear`... L'ancienne forme (`k!moderation ban`) marche encore.

## 1.26.1

- Les auto-rôles sont donnés à **tous les membres** : au démarrage du bot, puis toutes les 10 minutes, il rattrape ceux qui sont arrivés pendant qu'il était éteint. `k!addautorole` les donne aussi aux membres déjà là.
- Un auto-rôle retiré à la main est donc redonné. Pour l'arrêter : `k!removeautorole`.
- `k!diagnostic` signale un auto-rôle que le bot ne peut pas donner.

## 1.26.0

- **Suivi des invitations** : `k!invitations activer [#salon]`, `k!invitations classement`, `k!invitations desactiver`. Le bot dit qui a invité chaque nouveau membre. Il a besoin de la permission « Gérer le serveur ». En cas de doute, il écrit « invitation inconnue ».
- **Statistiques par jour** : arrivées, départs et messages, en nombres seulement, gardés 90 jours.
- **Annonces** : le bot publie un message écrit sur le site, une seule fois et sans prévenir personne avec une mention.
- `k!donnees` : les invitations sont dans l'export, la suppression et le refus du suivi.

## 1.25.1

- Un vocal temporaire reprend maintenant les permissions de son **salon de création** (avant : celles de la catégorie). Règle le salon de création, les vocaux suivent.
- Les vocaux déjà ouverts prennent ces permissions au prochain changement (ouvert, fermé, privé...).
- Si le salon de création donne une permission que le bot n'a pas, elle n'est pas copiée : `k!diagnostic` la montre.

## 1.25.0

- Site : bouton « Se connecter avec Discord ». Le bot vérifie l'identité, le site n'a pas besoin de joindre Discord (`DISCORD_CLIENT_SECRET`).
- Vocaux temporaires : la limite de renommage de Discord ne bloque plus la création et la suppression des autres vocaux.
- `k!vocal config` et `k!diagnostic` donnent la raison quand un vocal n'a pas pu être créé.

## 1.24.0

Première version publique.

- Données personnelles : `k!donnees voir | exporter | supprimer | refuser | accepter`.
- Durées de conservation : données d'un serveur quitté supprimées après 30 jours, activité d'un membre parti après 90 jours, sanctions après 3 ans, journal d'audit après 1 an.
- Chiffrement facultatif des fichiers de données (`DATA_ENCRYPTION_KEY`).
- Une personne exclue du bot voit la raison et comment contester.
