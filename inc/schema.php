<?php
// Tables du tableau de bord. Executees par install.php (CREATE TABLE IF NOT EXISTS : sans risque a relancer).
return [
    'CREATE TABLE IF NOT EXISTS k_sessions (
        id CHAR(64) NOT NULL PRIMARY KEY,
        user_id VARCHAR(25) NOT NULL,
        name VARCHAR(100) NOT NULL,
        avatar VARCHAR(64) NULL,
        csrf CHAR(32) NOT NULL,
        expires_at INT UNSIGNED NOT NULL,
        INDEX (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',

    'CREATE TABLE IF NOT EXISTS k_guilds (
        guild_id VARCHAR(25) NOT NULL PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        icon VARCHAR(255) NULL,
        members INT UNSIGNED NOT NULL DEFAULT 0,
        data MEDIUMTEXT NOT NULL,
        updated_at INT UNSIGNED NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',

    // Qui peut gerer quel serveur (liste envoyee par le bot).
    'CREATE TABLE IF NOT EXISTS k_managers (
        user_id VARCHAR(25) NOT NULL,
        guild_id VARCHAR(25) NOT NULL,
        PRIMARY KEY (user_id, guild_id),
        INDEX (guild_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',

    'CREATE TABLE IF NOT EXISTS k_bot (
        id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
        data MEDIUMTEXT NOT NULL,
        updated_at INT UNSIGNED NOT NULL,
        last_seen INT UNSIGNED NOT NULL DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',

    'CREATE TABLE IF NOT EXISTS k_actions (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        guild_id VARCHAR(25) NOT NULL,
        user_id VARCHAR(25) NOT NULL,
        field VARCHAR(40) NOT NULL,
        value VARCHAR(255) NULL,
        status ENUM(\'pending\',\'sent\',\'done\',\'failed\') NOT NULL DEFAULT \'pending\',
        attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
        message VARCHAR(255) NULL,
        created_at INT UNSIGNED NOT NULL,
        sent_at INT UNSIGNED NULL,
        done_at INT UNSIGNED NULL,
        INDEX (status),
        INDEX (guild_id, field)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',

    // Serveurs dont l\'utilisateur vient d\'ouvrir la page : le bot renvoie des chiffres frais a la prochaine synchro.
    'CREATE TABLE IF NOT EXISTS k_refresh (
        guild_id VARCHAR(25) NOT NULL PRIMARY KEY,
        requested_at INT UNSIGNED NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',

    // Petites valeurs du site : mesure du stockage, etat de la copie vers le bot.
    'CREATE TABLE IF NOT EXISTS k_meta (
        k VARCHAR(40) NOT NULL PRIMARY KEY,
        v MEDIUMTEXT NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',

    // Codes de connexion (k!dashboard) : le bot envoie l'empreinte du code, le site ne connait jamais le code en clair.
    'CREATE TABLE IF NOT EXISTS k_login_codes (
        code_hash CHAR(64) NOT NULL PRIMARY KEY,
        user_id VARCHAR(25) NOT NULL,
        name VARCHAR(100) NOT NULL,
        avatar VARCHAR(64) NULL,
        expires_at INT UNSIGNED NOT NULL,
        INDEX (user_id),
        INDEX (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',

    // Essais de code ratés (limite par adresse et au total : un code de 8 caracteres ne se devine pas).
    'CREATE TABLE IF NOT EXISTS k_login_fail (
        ip_hash CHAR(64) NOT NULL,
        at INT UNSIGNED NOT NULL,
        INDEX (ip_hash, at),
        INDEX (at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',

    // Messages des formulaires publics : contact et signalements. code_hash = empreinte du code de suivi donne a la personne.
    'CREATE TABLE IF NOT EXISTS k_messages (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        kind ENUM(\'contact\',\'report\') NOT NULL,
        code_hash CHAR(64) NOT NULL UNIQUE,
        user_id VARCHAR(25) NULL,
        name VARCHAR(100) NOT NULL DEFAULT \'\',
        email VARCHAR(190) NOT NULL DEFAULT \'\',
        reason VARCHAR(20) NOT NULL DEFAULT \'\',
        location VARCHAR(500) NOT NULL DEFAULT \'\',
        message TEXT NOT NULL,
        ip_hash CHAR(64) NULL,
        decision TEXT NULL,
        notified TINYINT UNSIGNED NOT NULL DEFAULT 0,
        created_at INT UNSIGNED NOT NULL,
        closed_at INT UNSIGNED NULL,
        INDEX (user_id),
        INDEX (ip_hash, created_at),
        INDEX (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',

    // Signatures deja vues (empeche de rejouer une requete du bot).
    'CREATE TABLE IF NOT EXISTS k_nonces (
        sig CHAR(64) NOT NULL PRIMARY KEY,
        expires_at INT UNSIGNED NOT NULL,
        INDEX (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
];
