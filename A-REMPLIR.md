# À remplir avant de mettre le site en ligne

Toutes les informations personnelles ont été retirées. Copie `inc/config.sample.php` vers `inc/config.php`, puis remplis ces cases dedans.

## Obligatoire

- [ ] `base_url` : ____________________ (adresse du site en `https://`, sans `/` final)
- [ ] `db_host` : ____________________
- [ ] `db_name` : ____________________
- [ ] `db_user` : ____________________
- [ ] `db_pass` : ____________________
- [ ] `bridge_secret` : ____________________ (32 caractères minimum, le même que `DASHBOARD_API_SECRET` du bot)
- [ ] `install_token` : ____________________ (12 caractères minimum)

## Pages légales (section `legal`)

- [ ] `publisher_name` : ____________________ (qui édite le site)
- [ ] `publisher_address` : ____________________
- [ ] `publisher_discord` : ____________________ (lien de ton profil Discord)
- [ ] `contact_email` : ____________________
- [ ] `site_host` : ____________________ (hébergeur du site : nom, adresse, contact)
- [ ] `site_server_country` : ____________________
- [ ] `bot_host` : ____________________ (hébergeur du bot : nom, adresse, contact)
- [ ] `bot_host_country` : ____________________
- [ ] Textes de `legal.php` relus et adaptés à ton cas

Ne publie jamais `inc/config.php` : il contient tes mots de passe. Supprime `install.php` du site après l'installation.
