<?php
// Pont avec le bot Discord. C'est le BOT qui appelle ce fichier (il n'a pas besoin d'adresse publique).
//   ping : test de connexion
//   push : le bot envoie l'etat de ses serveurs
//   sync : le bot rend compte des changements appliques et recupere ceux demandes sur le site
//   export_request : le bot demande une copie de TEST (k!testbackup site)
//   export_* : copie complete du site vers le bot quand le stockage approche de la limite (voir inc/storage.php)
// Chaque requete est signee (HMAC-SHA256 avec le secret partage), datee et utilisable une seule fois.
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/storage.php';
require __DIR__ . '/inc/voice.php';
require __DIR__ . '/inc/privacy.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    json_out(['error' => 'POST requis'], 405);
}
$route = $_GET['r'] ?? '';
if (!in_array($route, ['ping', 'push', 'sync', 'export_request', 'export_manifest', 'export_chunk', 'export_rows', 'export_cleanup', 'export_done', 'login_code', 'privacy_export', 'privacy_erase'], true)) {
    json_out(['error' => 'Introuvable'], 404);
}
$body = verify_bridge($route);
$now = time();

function touch_bot(int $now): void
{
    q('INSERT INTO k_bot (id, data, updated_at, last_seen) VALUES (1, \'{}\', 0, ?) ON DUPLICATE KEY UPDATE last_seen = VALUES(last_seen)', [$now]);
}

if ($route === 'ping') {
    touch_bot($now);
    json_out(['ok' => true, 'serverTime' => $now, 'version' => K_VERSION, 'php' => PHP_VERSION]);
}

if ($route === 'login_code') {
    // Le bot (qui connait l'identite Discord de la personne) enregistre l'empreinte d'un code de connexion.
    $hash = $body['hash'] ?? '';
    $userId = $body['userId'] ?? '';
    if (!is_string($hash) || !preg_match('/^[0-9a-f]{64}$/', $hash) || !valid_snowflake($userId)) {
        json_out(['error' => 'Demande invalide'], 400);
    }
    touch_bot($now);
    q('DELETE FROM k_login_codes WHERE user_id = ? OR expires_at < ?', [$userId, $now]); // un seul code valable par personne
    q('INSERT INTO k_login_codes (code_hash, user_id, name, avatar, expires_at) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), name = VALUES(name), avatar = VALUES(avatar), expires_at = VALUES(expires_at)', [
        $hash,
        $userId,
        kcut((string) ($body['name'] ?? $userId), 100),
        isset($body['avatar']) && is_string($body['avatar']) && preg_match('/^[A-Za-z0-9_]{1,64}$/', $body['avatar']) ? $body['avatar'] : null,
        $now + K_LOGIN_CODE_TTL,
    ]);
    json_out(['ok' => true, 'expiresIn' => K_LOGIN_CODE_TTL]);
}
// Demandes faites avec k!donnees : le bot connait l'identite Discord de la personne.
if ($route === 'privacy_export' || $route === 'privacy_erase') {
    $userId = $body['userId'] ?? '';
    if (!valid_snowflake($userId)) {
        json_out(['error' => 'Demande invalide'], 400);
    }
    touch_bot($now);
    ensure_schema_v3();
    if ($route === 'privacy_erase') {
        site_user_erase($userId);
        json_out(['ok' => true]);
    }
    json_out(['ok' => true, 'data' => site_user_export($userId)]);
}
if ($route === 'export_request') {
    touch_bot($now);
    json_out(export_request($now));
}
if ($route === 'export_manifest') {
    touch_bot($now);
    json_out(export_manifest($body, $now));
}
if ($route === 'export_chunk') {
    json_out(export_chunk($body, $now));
}
if ($route === 'export_rows') {
    json_out(export_rows($body, $now));
}
if ($route === 'export_cleanup') {
    json_out(export_cleanup($body, $now));
}
if ($route === 'export_done') {
    json_out(export_done($body, $now));
}

if ($route === 'push') {
    touch_bot($now);
    $pdo = db();
    $pdo->beginTransaction();
    try {
        if (isset($body['bot']) && is_array($body['bot'])) {
            $json = json_encode($body['bot'], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
            q('INSERT INTO k_bot (id, data, updated_at, last_seen) VALUES (1, ?, ?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = VALUES(updated_at), last_seen = VALUES(last_seen)', [$json, $now, $now]);
            // Serveurs que le bot a quittes : on les retire.
            if (isset($body['bot']['guildIds']) && is_array($body['bot']['guildIds'])) {
                $keep = array_values(array_filter($body['bot']['guildIds'], 'valid_snowflake'));
                if ($keep) {
                    $marks = implode(',', array_fill(0, count($keep), '?'));
                    q("DELETE FROM k_guilds WHERE guild_id NOT IN ($marks)", $keep);
                    q("DELETE FROM k_managers WHERE guild_id NOT IN ($marks)", $keep);
                } else {
                    q('DELETE FROM k_guilds');
                    q('DELETE FROM k_managers');
                }
            }
        }
        $saved = 0;
        foreach (($body['guilds'] ?? []) as $guild) {
            if (!is_array($guild) || !valid_snowflake($guild['id'] ?? null)) {
                continue;
            }
            $id = $guild['id'];
            $managers = array_values(array_unique(array_filter($guild['managers'] ?? [], 'valid_snowflake')));
            $data = $guild['data'] ?? [];
            $icon = isset($guild['icon']) && is_string($guild['icon']) && strpos($guild['icon'], 'https://cdn.discordapp.com/') === 0 ? $guild['icon'] : null;
            q('INSERT INTO k_guilds (guild_id, name, icon, members, data, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name), icon = VALUES(icon), members = VALUES(members), data = VALUES(data), updated_at = VALUES(updated_at)', [
                $id,
                kcut((string) ($guild['name'] ?? $id), 120),
                $icon,
                (int) ($guild['members'] ?? 0),
                json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE),
                $now,
            ]);
            q('DELETE FROM k_managers WHERE guild_id = ?', [$id]);
            foreach ($managers as $userId) {
                q('INSERT IGNORE INTO k_managers (user_id, guild_id) VALUES (?, ?)', [$userId, $id]);
            }
            $saved++;
        }
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        error_log('kerneldash push: ' . $e->getMessage());
        json_out(['error' => 'Enregistrement impossible'], 500);
    }
    json_out(['ok' => true, 'saved' => $saved]);
}

// ----- sync -----
touch_bot($now);
ensure_schema_v3();
if (random_int(1, 100) === 1) {
    purge_expired(); // meme sans visiteur, les donnees expirees sont effacees
    purge_privacy($now);
}

// 1. Resultats des changements appliques par le bot.
foreach (($body['acks'] ?? []) as $ack) {
    if (!is_array($ack) || !isset($ack['id']) || !is_numeric($ack['id'])) {
        continue;
    }
    $ok = !empty($ack['ok']);
    $message = kcut((string) ($ack['message'] ?? ''), 250);
    if (($ack['voice'] ?? false) === true) {
        finish_voice_action((int) $ack['id'], $ok, $message !== '' ? $message : null, $ack['data'] ?? null, $now);
    } elseif (($ack['privacy'] ?? false) === true) {
        try {
            finish_privacy_action((int) $ack['id'], $ok, $message !== '' ? $message : null, $ack['data'] ?? null, $now);
        } catch (Throwable $e) {
            error_log('kerneldash privacy: ' . $e->getMessage());
            q("UPDATE k_actions SET status = 'failed', message = 'Demande impossible sur le site. Écris k!donnees au bot en message privé.', done_at = ? WHERE id = ? AND field = 'privacy'", [$now, (int) $ack['id']]);
        }
    } else {
        q('UPDATE k_actions SET status = ?, message = ?, done_at = ? WHERE id = ? AND field <> \'voice\' AND status IN (\'sent\',\'pending\')', [$ok ? 'done' : 'failed', $message !== '' ? $message : null, $now, (int) $ack['id']]);
    }
}

if (!empty($body['acks'])) {
    wake_signal(); // un navigateur attend peut-etre ce resultat : il le recoit tout de suite
}

// 2. Changements restes sans reponse : on les renvoie (le bot les applique sans danger deux fois), 3 essais au plus.
q('UPDATE k_actions SET status = \'failed\', message = \'Le bot n\\\'a pas repondu\' WHERE field <> \'voice\' AND status = \'sent\' AND attempts >= 3 AND sent_at < ?', [$now - 45]);
q('UPDATE k_actions SET status = \'pending\' WHERE field <> \'voice\' AND status = \'sent\' AND attempts < 3 AND sent_at < ?', [$now - 45]);
// Demande jamais recuperee (bot arrete) : abandonnee apres 10 minutes.
q('UPDATE k_actions SET status = \'failed\', message = \'Bot hors ligne, reessaie plus tard\' WHERE status = \'pending\' AND created_at < ?', [$now - 600]);
expire_voice_actions($now); // Une demande vocale envoyée n'est jamais rejouée.

// Attente longue (optionnelle) : le bot laisse sa requete ouverte, on la rend des qu'il y a quelque chose a faire.
$wait = min(bridge_max_wait(), max(0, (int) ($body['wait'] ?? 0)));
if ($wait > 0) {
    wait_until(static function () {
        return (bool) q('SELECT 1 FROM k_actions WHERE status = \'pending\' LIMIT 1')->fetchColumn()
            || (bool) q('SELECT 1 FROM k_refresh WHERE requested_at >= ? LIMIT 1', [time() - 120])->fetchColumn();
    }, $wait);
    $now = time();
    touch_bot($now);
}

// 3. Changements a appliquer.
$pdo = db();
$pdo->beginTransaction();
try {
    $actions = q(
        "SELECT a.id, a.guild_id, a.user_id, a.field, a.value, a.created_at, v.v FROM k_actions a
         LEFT JOIN k_meta v ON a.field = 'voice' AND v.k = CONCAT('voice_action:', a.id)
         WHERE a.status = 'pending' ORDER BY a.id LIMIT 25 FOR UPDATE"
    )->fetchAll();
    if ($actions) {
        $ids = array_map(static fn($a) => (int) $a['id'], $actions);
        $marks = implode(',', array_fill(0, count($ids), '?'));
        q("UPDATE k_actions SET status = 'sent', attempts = attempts + 1, sent_at = ? WHERE id IN ($marks)", array_merge([$now], $ids));
    }
    $pdo->commit();
} catch (Throwable $e) {
    $pdo->rollBack();
    throw $e;
}

// 4. Serveurs dont quelqu'un regarde la page : le bot renvoie des chiffres frais.
$refresh = q('SELECT guild_id FROM k_refresh WHERE requested_at >= ? LIMIT 10', [$now - 120])->fetchAll(PDO::FETCH_COLUMN);
if ($refresh) {
    $marks = implode(',', array_fill(0, count($refresh), '?'));
    q("DELETE FROM k_refresh WHERE guild_id IN ($marks)", $refresh);
}

// 5. Stockage proche de la limite : on propose au bot de tout copier.
try {
    $exportOffer = storage_tick($now);
} catch (Throwable $e) {
    error_log('kerneldash storage: ' . $e->getMessage());
    $exportOffer = null;
}

json_out([
    'ok' => true,
    'serverTime' => $now,
    'export' => $exportOffer,
    'actions' => array_map(static fn($a) => [
        'id' => (int) $a['id'], 'guildId' => $a['guild_id'], 'userId' => $a['user_id'], 'field' => $a['field'],
        'value' => $a['field'] === 'voice' ? json_decode($a['v'] ?? '{}') : $a['value'],
        'createdAt' => (int) $a['created_at'],
    ], $actions),
    'refresh' => $refresh,
    'messages' => take_message_notices(),
]);
