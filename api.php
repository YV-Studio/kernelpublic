<?php
// API du tableau de bord (appelee par la page web). Format : api.php?r=<route>
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/storage.php';
require __DIR__ . '/inc/voice.php';
require __DIR__ . '/inc/privacy.php';
require __DIR__ . '/inc/legal.php';

$route = $_GET['r'] ?? '';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

$oauth = (bool) cfg('login_oauth', false) && cfg('discord_client_id', '') !== '' && cfg('discord_client_secret', '') !== '';

if ($route === 'status') {
    json_out(['oauth' => $oauth, 'botOnline' => bot_online()]);
}

// Connexion par code : la personne ecrit k!dashboard au bot, tape le code ici. Aucun appel du site vers Discord.
if ($route === 'login') {
    if ($method !== 'POST') {
        json_out(['error' => 'POST requis'], 405);
    }
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin !== '' && rtrim($origin, '/') !== base_url()) {
        json_out(['error' => 'Origine refusee'], 403);
    }
    if (login_blocked()) {
        json_out(['error' => 'Trop d\'essais. Patiente quelques minutes.'], 429);
    }
    $body = read_json_body(2_000);
    $code = strtoupper(preg_replace('/[\s-]+/', '', (string) ($body['code'] ?? '')));
    $row = preg_match('/^[A-HJ-NP-Z2-9]{8}$/', $code)
        ? q('SELECT user_id, name, avatar FROM k_login_codes WHERE code_hash = ? AND expires_at >= ?', [hash('sha256', $code), time()])->fetch()
        : false;
    if (!$row) {
        q('INSERT INTO k_login_fail (ip_hash, at) VALUES (?, ?)', [login_ip_hash(), time()]);
        json_out(['error' => 'Code invalide ou expire. Ecris k!dashboard au bot pour en avoir un nouveau.'], 400);
    }
    q('DELETE FROM k_login_codes WHERE code_hash = ?', [hash('sha256', $code)]); // un code ne sert qu'une fois
    create_session(['id' => $row['user_id'], 'global_name' => $row['name'], 'username' => $row['name'], 'avatar' => $row['avatar']]);
    json_out(['ok' => true]);
}

$session = require_session();
$userId = (string) $session['user_id'];

if ($route === 'me') {
    $owner = is_bot_owner($userId);
    $rows = q('SELECT g.guild_id, g.name, g.icon, g.members FROM k_guilds g JOIN k_managers m ON m.guild_id = g.guild_id WHERE m.user_id = ? ORDER BY g.name', [$userId])->fetchAll();
    json_out([
        'user' => ['id' => $userId, 'name' => $session['name'], 'avatar' => $session['avatar']],
        'csrf' => $session['csrf'],
        'owner' => $owner,
        'botOnline' => bot_online(),
        'guilds' => array_map(static fn($g) => ['id' => $g['guild_id'], 'name' => $g['name'], 'icon' => $g['icon'], 'members' => (int) $g['members']], $rows),
    ]);
}

if ($route === 'bot') {
    if (!is_bot_owner($userId)) {
        json_out(['error' => 'Reserve au proprietaire du bot'], 403);
    }
    $row = bot_row();
    $data = bot_data();
    $data['lastSeen'] = $row ? (int) $row['last_seen'] : 0;
    $data['online'] = bot_online();
    $data['storage'] = meta_get('storage');
    $export = meta_get('export');
    $data['export'] = $export ? array_intersect_key($export, array_flip(['state', 'offeredAt', 'startedAt', 'finishedAt', 'files', 'bytes', 'skipped', 'cleanedFiles', 'freedBytes', 'message'])) : null;
    ensure_schema_v3();
    $data['legalMissing'] = legal_missing();
    $data['messages'] = array_map(static fn($m) => [
        'id' => (int) $m['id'], 'kind' => $m['kind'], 'userId' => $m['user_id'], 'name' => $m['name'], 'email' => $m['email'],
        'reason' => K_REPORT_REASONS[$m['reason']] ?? '', 'location' => $m['location'], 'message' => $m['message'],
        'decision' => $m['decision'], 'at' => (int) $m['created_at'], 'closedAt' => $m['closed_at'] ? (int) $m['closed_at'] : null,
    ], q('SELECT * FROM k_messages ORDER BY closed_at IS NOT NULL, id DESC LIMIT 100')->fetchAll());
    json_out($data);
}

// Reponse a un message ou decision sur un signalement : la personne la lit avec son code de suivi.
if ($route === 'message_reply') {
    if ($method !== 'POST') {
        json_out(['error' => 'POST requis'], 405);
    }
    require_csrf($session);
    if (!is_bot_owner($userId)) {
        json_out(['error' => 'Reserve au proprietaire du bot'], 403);
    }
    ensure_schema_v3();
    $body = read_json_body(20_000);
    $id = $body['id'] ?? 0;
    $decision = is_string($body['decision'] ?? null) ? trim($body['decision']) : '';
    if (!is_int($id) || text_length($decision) < 10 || text_length($decision) > 3000) {
        json_out(['error' => 'Écris une réponse de 10 à 3000 caractères'], 400);
    }
    $done = q('UPDATE k_messages SET decision = ?, closed_at = ? WHERE id = ?', [$decision, time(), $id])->rowCount();
    json_out($done ? ['ok' => true] : ['error' => 'Message introuvable'], $done ? 200 : 404);
}

// « Mes donnees » : l'identifiant vient TOUJOURS de la session, jamais de la requete.
if ($route === 'privacy') {
    if ($method !== 'POST') {
        json_out(['error' => 'POST requis'], 405);
    }
    require_csrf($session);
    $body = read_json_body(1_000);
    $op = $body['op'] ?? '';
    if (!is_string($op) || !in_array($op, ['status', 'export', 'erase', 'optout', 'optin'], true)) {
        json_out(['error' => 'Action inconnue'], 400);
    }
    if ($op === 'erase' && ($body['confirmed'] ?? false) !== true) {
        json_out(['error' => 'Confirmation requise'], 400);
    }
    if (!bot_online()) {
        json_out(['error' => 'Le bot est hors ligne. Réessaie plus tard, ou écris-nous avec la page Contact.'], 503);
    }
    if (version_compare((string) (bot_data()['version'] ?? '0'), '1.24.0', '<')) {
        json_out(['error' => 'Le bot doit être mis à jour (1.24.0 ou plus). En attendant, utilise la page Contact.'], 409);
    }
    ensure_schema_v3();
    purge_privacy(time());
    $id = queue_privacy_action($session, $op);
    wake_signal();
    json_out(['id' => $id]);
}

// Actions du PROPRIETAIRE DU BOT sur le bot lui-meme (pas sur le contenu des serveurs) : faire quitter un serveur, blacklist,
// activer ou retirer la version Pro d'un serveur (seul moyen de la changer : ni les administrateurs ni un import ne le peuvent).
// Le site verifie, puis le bot reverifie lui-meme que la personne est bien son proprietaire avant d'agir.
if ($route === 'owner') {
    if ($method !== 'POST') {
        json_out(['error' => 'POST requis'], 405);
    }
    require_csrf($session);
    if (!is_bot_owner($userId)) {
        json_out(['error' => 'Reserve au proprietaire du bot'], 403);
    }
    ensure_schema_v2();
    $body = read_json_body(5_000);
    $op = $body['op'] ?? '';
    $target = (string) ($body['target'] ?? '');
    $reason = trim((string) ($body['reason'] ?? ''));
    if (!is_string($op) || !in_array($op, ['leave', 'bl_add', 'bl_remove', 'gbl_remove', 'pro'], true)) {
        json_out(['error' => 'Action inconnue'], 400);
    }
    if (!valid_snowflake($target)) {
        json_out(['error' => 'Identifiant invalide (17 a 20 chiffres)'], 400);
    }
    if (kcut($reason, 101) !== kcut($reason, 100)) {
        json_out(['error' => 'Raison trop longue (100 caracteres)'], 400);
    }
    $value = json_encode(['reason' => $reason, 'blacklist' => !empty($body['blacklist']), 'pro' => !empty($body['pro'])], JSON_UNESCAPED_UNICODE);
    $waiting = (int) q('SELECT COUNT(*) FROM k_actions WHERE user_id = ? AND field LIKE \'owner\\_%\' AND status IN (\'pending\',\'sent\')', [$userId])->fetchColumn();
    if ($waiting >= 20) {
        json_out(['error' => 'Trop d\'actions en attente, patiente quelques secondes'], 429);
    }
    q('INSERT INTO k_actions (guild_id, user_id, field, value, created_at) VALUES (?, ?, ?, ?, ?)', [$target, $userId, 'owner_' . $op, $value, time()]);
    wake_signal();
    json_out(['ok' => true, 'id' => (int) db()->lastInsertId(), 'botOnline' => bot_online()]);
}

if ($route === 'guild') {
    $guildId = $_GET['id'] ?? '';
    if (!valid_snowflake($guildId) || !can_manage($userId, $guildId)) {
        json_out(['error' => 'Acces refuse'], 403);
    }
    $row = q('SELECT data, updated_at FROM k_guilds WHERE guild_id = ?', [$guildId])->fetch();
    if (!$row) {
        json_out(['error' => 'Serveur inconnu du bot'], 404);
    }
    // Demande au bot des chiffres frais (il repond a sa prochaine synchro, une dizaine de secondes).
    q('INSERT INTO k_refresh (guild_id, requested_at) VALUES (?, ?) ON DUPLICATE KEY UPDATE requested_at = VALUES(requested_at)', [$guildId, time()]);
    wake_signal();
    $data = json_decode($row['data'], true) ?: [];
    $data['updatedAt'] = (int) $row['updated_at'];
    $data['botOnline'] = bot_online();
    json_out($data);
}

if ($route === 'settings') {
    if ($method !== 'POST') {
        json_out(['error' => 'POST requis'], 405);
    }
    require_csrf($session);
    $body = read_json_body(10_000);
    $guildId = $body['guildId'] ?? '';
    $field = $body['field'] ?? '';
    $value = $body['value'] ?? null;

    if (!valid_snowflake($guildId) || !can_manage($userId, $guildId)) {
        json_out(['error' => 'Acces refuse'], 403);
    }
    if (!is_string($field)) {
        json_out(['error' => 'Reglage inconnu'], 400);
    }
    if (!in_array($field, K_MANAGED_FIELDS, true)) {
        // Reglage d'une fonction (schema envoye par le bot) : forme verifiee ici, le reste par le bot.
        $spec = schema_field($guildId, $field);
        if ($spec === null) {
            json_out(['error' => 'Reglage inconnu'], 400);
        }
        [$stored, $problem] = schema_value($spec, $value);
        if ($problem !== null) {
            json_out(['error' => $problem], 400);
        }
    } elseif (in_array($field, K_BOOLEAN_FIELDS, true)) {
        if (!is_bool($value)) {
            json_out(['error' => 'Valeur invalide'], 400);
        }
        $stored = $value ? '1' : '0';
    } else {
        if ($value === null || $value === '') {
            $stored = null;
        } elseif (valid_snowflake($value)) {
            $stored = $value;
        } else {
            json_out(['error' => 'Salon invalide'], 400);
        }
    }
    // Pas plus de 15 changements en attente par personne : evite de saturer le bot.
    $waiting = (int) q('SELECT COUNT(*) FROM k_actions WHERE user_id = ? AND status IN (\'pending\',\'sent\')', [$userId])->fetchColumn();
    if ($waiting >= 15) {
        json_out(['error' => 'Trop de changements en attente, patiente quelques secondes'], 429);
    }
    // Un nouveau changement sur le meme reglage remplace celui qui n'est pas encore parti.
    q('DELETE FROM k_actions WHERE guild_id = ? AND field = ? AND status = \'pending\'', [$guildId, $field]);
    q('INSERT INTO k_actions (guild_id, user_id, field, value, created_at) VALUES (?, ?, ?, ?, ?)', [$guildId, $userId, $field, $stored, time()]);
    wake_signal(); // le bot, qui attend, part tout de suite
    json_out(['ok' => true, 'id' => (int) db()->lastInsertId(), 'botOnline' => bot_online()]);
}

if ($route === 'voice') {
    if ($method !== 'POST') {
        json_out(['error' => 'POST requis'], 405);
    }
    require_csrf($session);
    if (!bot_online()) {
        json_out(['error' => 'Kernel est hors ligne. Réessaie quand le bot est connecté.'], 503);
    }
    if (version_compare((string) (bot_data()['version'] ?? '0'), '1.19.1', '<')) {
        json_out(['error' => 'Mets Kernel à jour en 1.19.1 ou plus récent pour utiliser les vocaux ici.'], 409);
    }
    expire_voice_actions(time());
    $id = queue_voice_action($session, read_json_body(5_000));
    wake_signal();
    json_out(['id' => $id]);
}

if ($route === 'action') {
    $id = $_GET['id'] ?? '';
    if (!is_string($id) || !ctype_digit($id)) {
        json_out(['error' => 'Identifiant invalide'], 400);
    }
    $fetchAction = static function () use ($id, $userId) {
        return q(
            "SELECT a.status, a.message, a.field, a.created_at, v.v FROM k_actions a
             LEFT JOIN k_meta v ON a.field IN ('voice', 'privacy') AND v.k = CONCAT(a.field, '_action:', a.id)
             WHERE a.id = ? AND a.user_id = ?",
            [(int) $id, $userId]
        )->fetch();
    };
    $row = $fetchAction();
    // ?wait=1 : la requete reste ouverte (8 s au plus) et repond des que le bot a termine, au lieu de sondages toutes les 2 s.
    if ($row && !empty($_GET['wait']) && in_array($row['status'], ['pending', 'sent'], true)) {
        wait_until(static function () use (&$row, $fetchAction) {
            $row = $fetchAction();
            return !$row || !in_array($row['status'], ['pending', 'sent'], true);
        }, K_ACTION_MAX_WAIT);
    }
    if (!$row) {
        json_out(['error' => 'Introuvable'], 404);
    }
    $result = ['status' => $row['status'], 'message' => $row['message']];
    if ($row['field'] === 'voice') {
        if ((int) $row['created_at'] < time() - K_VOICE_RESULT_TTL) {
            json_out(['error' => 'Demande vocale expirée. Actualise le panneau.'], 404);
        }
        if ($row['status'] === 'done') {
            $result['data'] = json_decode($row['v'] ?? '{}', true);
        }
    }
    if ($row['field'] === 'privacy' && $row['status'] === 'done') {
        if ($row['v'] === null) {
            json_out(['error' => 'Résultat expiré. Refais la demande.'], 404);
        }
        $result['data'] = json_decode($row['v'], true);
        q('DELETE FROM k_meta WHERE k = ?', ['privacy_action:' . $id]); // remis une fois, puis efface
    }
    json_out($result);
}

json_out(['error' => 'Introuvable'], 404);
