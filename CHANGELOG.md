# Changelog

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
