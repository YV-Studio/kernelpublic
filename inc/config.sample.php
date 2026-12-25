<?php
// Copie ce fichier vers inc/config.php puis remplis chaque valeur. Ne partage jamais config.php.
return [
    // Adresse du site, sans "/" final.
    // [ ] A REMPLIR
    'base_url' => '',

    // Base MySQL creee dans le panneau InfinityFree (MySQL Databases). L'hote ressemble a sql123.infinityfree.com.
    // [ ] A REMPLIR (les 4 lignes)
    'db_host' => '',
    'db_name' => '',
    'db_user' => '',
    'db_pass' => '',

    // CONNEXION : par defaut, par CODE (ecris k!dashboard au bot en message prive). Rien a configurer.
    // La connexion "Se connecter avec Discord" (OAuth) demande que le site puisse joindre discord.com : InfinityFree ne le permet pas.
    // Mets true seulement si install.php dit que le site joint discord.com, puis remplis les deux lignes suivantes.
    'login_oauth' => false,
    'discord_client_id' => '',
    'discord_client_secret' => '',
    // (Portail developpeur Discord > OAuth2 : identifiant de l'application et Client Secret.)

    // Secret partage avec le bot (DASHBOARD_API_SECRET dans agarder/.env). Au moins 32 caracteres.
    // Exemple pour en creer un : ouvre install.php, il en propose un.
    // [ ] A REMPLIR
    'bridge_secret' => '',

    // Attente longue : secondes pendant lesquelles le site garde la requete du bot ouverte pour repondre des qu'un changement
    // arrive (0 = desactive, 25 au plus). Si l'hebergeur coupe les requetes longues, mets 0 : le bot verifiera toutes les 10 s.
    'bridge_wait_max' => 15,

    // Mot de passe de la page install.php (a supprimer du site une fois l'installation finie).
    // [ ] A REMPLIR
    'install_token' => '',

    // Stockage : quand le site approche de la limite de l'hebergement, il propose au bot de copier TOUT (fichiers + base).
    // InfinityFree : 5 Go. La copie est proposee a partir de storage_alert_percent % (90 % = 4,5 Go).
    'storage_limit_mb' => 5120,
    'storage_alert_percent' => 90,
    // Delai minimum entre deux copies completes (evite de recopier des Go tous les jours).
    'storage_export_cooldown_hours' => 168,

    // Apres une copie complete et verifiee, le site SUPPRIME ce que le bot a recu et qui n'est pas du code (fichiers temporaires,
    // logs, envois...), pour liberer la place. Chaque fichier n'est supprime que si son empreinte SHA-256 est identique a celle de la
    // copie du bot. Jamais supprimes : le code du site, inc/config.php, les fichiers de l'hebergeur (.htaccess, .well-known...).
    // Mets false pour que le site ne supprime jamais rien.
    'storage_cleanup_after_copy' => true,
    // Fichiers ou dossiers a ne JAMAIS supprimer (par exemple un autre site mis dans htdocs). Exemple : ['mon-autre-site', 'photos/vacances']
    'storage_keep_paths' => [],

    // PAGES LEGALES (mentions legales, confidentialite...). Une valeur vide s'affiche « non communique » : rien n'est invente.
    // L'onglet Bot du tableau de bord te liste ce qui manque.
    'legal' => [
        // [ ] A REMPLIR : qui edite le site (nom ou societe) et son adresse.
        'publisher_name' => '',
        'publisher_address' => '',
        // [ ] A REMPLIR : lien de ton profil Discord (https://discord.com/users/TON_IDENTIFIANT).
        'publisher_discord' => '',
        // [ ] A REMPLIR : adresse e-mail PUBLIQUE de contact.
        'contact_email' => '',
        // [ ] A REMPLIR : hebergeur du site (nom, adresse, contact) et pays de ses serveurs.
        'site_host' => '',
        'site_server_country' => '',
        // [ ] A REMPLIR : hebergeur du bot (nom, adresse, contact) et pays ou il tourne.
        'bot_host' => '',
        'bot_host_country' => '',
    ],

    // Duree d'une connexion, en heures.
    'session_hours' => 6,
];
