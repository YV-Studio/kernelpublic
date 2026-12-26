# À remplir avant de lancer le bot

Toutes les informations personnelles ont été retirées de cette version. Copie `.env.example` vers `agarder/.env`, puis remplis ces cases.

## Obligatoire

- [ ] `TOKEN` : ____________________ (portail développeur Discord > ton application > Bot)
- [ ] `BOT_OWNER_ID` : ____________________ (ton identifiant Discord : mode développeur, clic droit sur ton profil, « Copier l'identifiant »)
- [ ] **Server Members Intent** activé dans le portail développeur
- [ ] **Message Content Intent** activé dans le portail développeur

## Facultatif

- [ ] `BOT_TIMEZONE` : ____________________ (défaut : `Europe/Paris`)
- [ ] `TWITCH_CLIENT_ID` : ____________________
- [ ] `TWITCH_CLIENT_SECRET` : ____________________
- [ ] `YOUTUBE_API_KEY` : ____________________
- [ ] `DASHBOARD_API_URL` : ____________________ (adresse de ton site, en `https://`)
- [ ] `DASHBOARD_API_SECRET` : ____________________ (32 caractères minimum, le même que sur le site)
- [ ] `DISCORD_CLIENT_SECRET` : ____________________ (portail développeur > OAuth2, pour le bouton « Se connecter avec Discord » du site)
- [ ] `LEGAL_SITE_URL` : ____________________ (site où se trouvent tes pages légales)
- [ ] `DATA_ENCRYPTION_KEY` : ____________________ (clé perdue = données perdues)
- [ ] Émojis de `assets/emojis/` importés dans ton application Discord

## Si tu proposes le bot à d'autres personnes

Tu deviens responsable des données qu'il enregistre.

- [ ] Ta politique de confidentialité : ____________________
- [ ] Tes conditions d'utilisation : ____________________
- [ ] Ton moyen de contact : ____________________
- [ ] Ces deux adresses ajoutées dans le portail développeur Discord

Ne publie jamais ton fichier `agarder/.env` : il contient ton token.
