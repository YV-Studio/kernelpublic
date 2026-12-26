<?php
// Retour de Discord. L'hebergeur ne laisse pas le site joindre discord.com : le code a usage unique est transmis au bot, qui
// verifie l'identite (scope « identify » seulement) puis l'enregistre pour ce navigateur. Le site ne recoit jamais de jeton Discord.
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';

const K_OAUTH_TIMEOUT = 45;     // au-dela, on arrete d'attendre le bot
const K_OAUTH_MAX_WAITING = 10; // demandes en attente en meme temps, tout le monde compris

$secret = $_COOKIE['kstate'] ?? '';
if (!is_string($secret) || !preg_match('/^[0-9a-f]{64}$/', $secret)) {
    fail_page(400, 'Connexion expirée. Réessaie depuis la page d\'accueil.');
}
$hash = hash('sha256', $secret);

if (!isset($_GET['wait'])) {
    // 1. Retour de Discord : verifier que la demande vient de ce navigateur, puis la confier au bot.
    $state = $_GET['state'] ?? '';
    if (!is_string($state) || !hash_equals(oauth_state($secret), $state)) {
        fail_page(400, 'Connexion refusée (demande inconnue). Réessaie depuis la page d\'accueil.');
    }
    if (isset($_GET['error'])) {
        set_cookie('kstate', '', 0);
        fail_page(400, 'Connexion annulée.');
    }
    $code = $_GET['code'] ?? '';
    if (!is_string($code) || !preg_match('/^[A-Za-z0-9._-]{10,150}$/', $code)) {
        fail_page(400, 'Réponse de Discord illisible. Réessaie depuis la page d\'accueil.');
    }
    if (login_blocked()) {
        fail_page(429, 'Trop d\'essais. Patiente quelques minutes.');
    }
    if (oauth_client_id() === null || !bot_online()) {
        fail_page(503, 'Le bot ne répond pas en ce moment. Réessaie plus tard.');
    }
    $value = $code . ':' . $hash;
    $known = q("SELECT 1 FROM k_actions WHERE guild_id = '0' AND field = 'oauth' AND value = ?", [$value])->fetchColumn();
    if (!$known) {
        $waiting = (int) q("SELECT COUNT(*) FROM k_actions WHERE guild_id = '0' AND field = 'oauth' AND status IN ('pending', 'sent') AND created_at >= ?", [time() - K_OAUTH_TIMEOUT])->fetchColumn();
        if ($waiting >= K_OAUTH_MAX_WAITING) {
            fail_page(429, 'Beaucoup de connexions en même temps. Réessaie dans une minute.');
        }
        q("DELETE FROM k_actions WHERE guild_id = '0' AND field = 'oauth' AND value LIKE ?", ['%:' . $hash]);
        q("INSERT INTO k_actions (guild_id, user_id, field, value, created_at) VALUES ('0', '0', 'oauth', ?, ?)", [$value, time()]);
        wake_signal();
    }
    header('Cache-Control: no-store');
    header('Location: callback.php?wait=1', true, 302); // le code quitte la barre d'adresse
    exit;
}

// 2. Attendre la reponse du bot : la page se recharge toute seule tant qu'elle n'est pas la.
$find = static fn() => q("SELECT id, status, message, created_at FROM k_actions WHERE guild_id = '0' AND field = 'oauth' AND value LIKE ? ORDER BY id DESC LIMIT 1", ['%:' . $hash])->fetch();
wait_until(static function () use ($find) {
    $row = $find();
    return !$row || in_array($row['status'], ['done', 'failed'], true);
}, min(5, bridge_max_wait()));
$row = $find();
if (!$row) {
    fail_page(400, 'Connexion expirée. Réessaie depuis la page d\'accueil.');
}

if (!in_array($row['status'], ['done', 'failed'], true) && time() - (int) $row['created_at'] < K_OAUTH_TIMEOUT) {
    security_headers();
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="1">'
        . '<title>Connexion</title><body style="font:16px system-ui,sans-serif;max-width:520px;margin:15vh auto;padding:0 20px"><h2>Kernel Dashboard</h2><p>Connexion en cours...</p></body></html>';
    exit;
}

q('DELETE FROM k_actions WHERE id = ?', [(int) $row['id']]);
set_cookie('kstate', '', 0);
if ($row['status'] !== 'done') {
    if ($row['status'] === 'failed') {
        q('INSERT INTO k_login_fail (ip_hash, at) VALUES (?, ?)', [login_ip_hash(), time()]);
    }
    fail_page($row['status'] === 'failed' ? 400 : 504, $row['status'] === 'failed' ? (string) $row['message'] : 'Le bot n\'a pas répondu à temps. Réessaie.');
}

$person = q('SELECT user_id, name, avatar FROM k_login_codes WHERE code_hash = ? AND expires_at >= ?', [$hash, time()])->fetch();
if (!$person || q('DELETE FROM k_login_codes WHERE code_hash = ?', [$hash])->rowCount() !== 1) {
    fail_page(400, 'Connexion expirée. Réessaie depuis la page d\'accueil.');
}
create_session(['id' => $person['user_id'], 'global_name' => $person['name'], 'username' => $person['name'], 'avatar' => $person['avatar']]);
header('Location: ./', true, 302);
