<?php
// Fonctions communes : configuration, base de donnees, sessions, reponses JSON, signature du bot.
declare(strict_types=1);

const K_VERSION = '1.4.0';

// Coupe un texte UTF-8 a $max caracteres (sans dependre de l'extension mbstring, absente de certains hebergements).
function kcut(string $text, int $max): string
{
    if (function_exists('mb_substr')) {
        return mb_substr($text, 0, $max);
    }
    $chars = preg_split('//u', $text, -1, PREG_SPLIT_NO_EMPTY);
    return $chars === false ? substr($text, 0, $max) : implode('', array_slice($chars, 0, $max));
}

const K_BOT_ONLINE_SECONDS = 90;     // le bot est "en ligne" s'il a contacte le site il y a moins de 90 s
const K_LOGIN_CODE_TTL = 300;        // un code de connexion vaut 5 minutes, une seule fois
const K_LOGIN_FAIL_WINDOW = 600;     // fenetre de comptage des essais rates
const K_LOGIN_MAX_FAILS_IP = 8;      // essais rates par adresse dans la fenetre
const K_LOGIN_MAX_FAILS_ALL = 80;    // essais rates au total dans la fenetre (adresses partagees, attaque repartie)
const K_SIGNATURE_WINDOW = 120;      // tolerance d'horloge entre le bot et le site, en secondes
const K_MANAGED_FIELDS = ['logChannelId', 'startupChannelId', 'suggestionChannelId', 'birthdayChannelId', 'bugReportChannelId', 'confessionChannelId', 'antiSpam', 'levelsEnabled', 'levelMessages'];
const K_BOOLEAN_FIELDS = ['antiSpam', 'levelsEnabled', 'levelMessages'];

function cfg(string $key, $default = null)
{
    static $config = null;
    if ($config === null) {
        $file = __DIR__ . '/config.php';
        if (!is_file($file)) {
            fail_page(503, 'Site pas encore configure : copie inc/config.sample.php vers inc/config.php et remplis-le.');
        }
        $config = require $file;
    }
    return $config[$key] ?? $default;
}

function base_url(): string
{
    return rtrim((string) cfg('base_url', ''), '/');
}

function is_https(): bool
{
    return strpos(base_url(), 'https://') === 0;
}

function db(): PDO
{
    static $pdo = null;
    if ($pdo === null) {
        $dsn = 'mysql:host=' . cfg('db_host') . ';dbname=' . cfg('db_name') . ';charset=utf8mb4';
        try {
            $pdo = new PDO($dsn, (string) cfg('db_user'), (string) cfg('db_pass'), [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
                PDO::ATTR_TIMEOUT => 8,
            ]);
        } catch (Throwable $e) {
            error_log('kerneldash db: ' . $e->getMessage());
            fail_page(503, 'Base de donnees indisponible. Verifie inc/config.php et lance install.php.');
        }
    }
    return $pdo;
}

function q(string $sql, array $params = []): PDOStatement
{
    $stmt = db()->prepare($sql);
    $stmt->execute($params);
    return $stmt;
}

// ----- Reponses ---------------------------------------------------------------------------------------------

function security_headers(): void
{
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: same-origin');
    header('Cache-Control: no-store');
    if (is_https()) {
        header('Strict-Transport-Security: max-age=15552000');
    }
}

function json_out($data, int $status = 200): void
{
    http_response_code($status);
    security_headers();
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function fail_page(int $status, string $message): void
{
    http_response_code($status);
    security_headers();
    header('Content-Type: text/html; charset=utf-8');
    $safe = htmlspecialchars($message, ENT_QUOTES, 'UTF-8');
    echo '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        . '<title>Kernel Dashboard</title><body style="font:16px system-ui,sans-serif;max-width:520px;margin:15vh auto;padding:0 20px">'
        . '<h2>Kernel Dashboard</h2><p>' . $safe . '</p><p><a href="/">Retour</a> - <a href="/legal.php?p=mentions">Mentions légales</a> - <a href="/legal.php?p=confidentialite">Confidentialité</a></p></body>';
    exit;
}

function read_json_body(int $maxBytes = 1_500_000): array
{
    $raw = file_get_contents('php://input', false, null, 0, $maxBytes + 1);
    if ($raw === false || strlen($raw) > $maxBytes) {
        json_out(['error' => 'Requete trop grosse'], 413);
    }
    if ($raw === '') {
        return [];
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        json_out(['error' => 'JSON invalide'], 400);
    }
    return $data;
}

// ----- Cookies et sessions ------------------------------------------------------------------------------------

function set_cookie(string $name, string $value, int $maxAge): void
{
    setcookie($name, $value, [
        'expires' => $maxAge > 0 ? time() + $maxAge : time() - 3600,
        'path' => '/',
        'secure' => is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function session_ttl(): int
{
    return max(1, (int) cfg('session_hours', 6)) * 3600;
}

function create_session(array $user): void
{
    $token = bin2hex(random_bytes(32));
    q('INSERT INTO k_sessions (id, user_id, name, avatar, csrf, expires_at) VALUES (?, ?, ?, ?, ?, ?)', [
        hash('sha256', $token),
        (string) $user['id'],
        kcut((string) ($user['global_name'] ?: $user['username']), 100),
        $user['avatar'] ?? null,
        bin2hex(random_bytes(16)),
        time() + session_ttl(),
    ]);
    set_cookie('ksid', $token, session_ttl());
}

function purge_expired(): void
{
    $now = time();
    q('DELETE FROM k_sessions WHERE expires_at < ?', [$now]);
    q('DELETE FROM k_nonces WHERE expires_at < ?', [$now]);
    q('DELETE FROM k_login_codes WHERE expires_at < ?', [$now]);
    q('DELETE FROM k_login_fail WHERE at < ?', [$now - K_LOGIN_FAIL_WINDOW]);
    q('DELETE FROM k_actions WHERE field <> \'voice\' AND status IN (\'done\',\'failed\') AND created_at < ?', [$now - 7 * 86400]);
    q('DELETE FROM k_actions WHERE field = \'oauth\' AND created_at < ?', [$now - 600]);
    q('DELETE FROM k_refresh WHERE requested_at < ?', [$now - 600]);
}

// Trop d'essais de code rates ? (par adresse, puis au total). Les adresses ne sont gardees qu'en empreinte.
function login_ip_hash(): string
{
    return hash('sha256', (string) ($_SERVER['REMOTE_ADDR'] ?? '?') . '|' . (string) cfg('bridge_secret', ''));
}

function login_blocked(): bool
{
    $since = time() - K_LOGIN_FAIL_WINDOW;
    $mine = (int) q('SELECT COUNT(*) FROM k_login_fail WHERE ip_hash = ? AND at >= ?', [login_ip_hash(), $since])->fetchColumn();
    if ($mine >= K_LOGIN_MAX_FAILS_IP) {
        return true;
    }
    return (int) q('SELECT COUNT(*) FROM k_login_fail WHERE at >= ?', [$since])->fetchColumn() >= K_LOGIN_MAX_FAILS_ALL;
}

function current_session(): ?array
{
    $token = $_COOKIE['ksid'] ?? '';
    if (!is_string($token) || !preg_match('/^[0-9a-f]{64}$/', $token)) {
        return null;
    }
    $row = q('SELECT * FROM k_sessions WHERE id = ? AND expires_at >= ?', [hash('sha256', $token), time()])->fetch();
    if (random_int(1, 50) === 1) {
        purge_expired(); // nettoyage de temps en temps : les sessions ne s'accumulent pas
    }
    return $row ?: null;
}

function destroy_session(): void
{
    $token = $_COOKIE['ksid'] ?? '';
    if (is_string($token) && preg_match('/^[0-9a-f]{64}$/', $token)) {
        q('DELETE FROM k_sessions WHERE id = ?', [hash('sha256', $token)]);
    }
    set_cookie('ksid', '', 0);
}

function require_session(): array
{
    $session = current_session();
    if (!$session) {
        json_out(['error' => 'Non connecte'], 401);
    }
    return $session;
}

// Requetes qui modifient quelque chose : meme origine + jeton CSRF de la session.
function require_csrf(array $session): void
{
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin !== '' && rtrim($origin, '/') !== base_url()) {
        json_out(['error' => 'Origine refusee'], 403);
    }
    $sent = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!is_string($sent) || !hash_equals((string) $session['csrf'], $sent)) {
        json_out(['error' => 'Jeton de securite invalide, recharge la page'], 403);
    }
}

// ----- Etat du bot ---------------------------------------------------------------------------------------------

function bot_row(): ?array
{
    $row = q('SELECT data, updated_at, last_seen FROM k_bot WHERE id = 1')->fetch();
    return $row ?: null;
}

function bot_data(): array
{
    $row = bot_row();
    $data = $row ? json_decode($row['data'], true) : null;
    return is_array($data) ? $data : [];
}

function bot_online(): bool
{
    $row = bot_row();
    return $row !== null && (time() - (int) $row['last_seen']) <= K_BOT_ONLINE_SECONDS;
}

// Bouton « Se connecter avec Discord » : le bot annonce l'identifiant de son application quand il a le Client Secret.
function oauth_client_id(): ?string
{
    $id = bot_data()['oauthClientId'] ?? null;
    return valid_snowflake($id) ? $id : null;
}

// Le cookie kstate garde un secret propre au navigateur. Discord ne voit que cette empreinte, differente de celle donnee au bot.
function oauth_state(string $secret): string
{
    return hash('sha256', 'state|' . $secret);
}

function is_bot_owner(string $userId): bool
{
    $owner = bot_data()['ownerId'] ?? null;
    return is_string($owner) && $owner !== '' && hash_equals($owner, $userId);
}

function can_manage(string $userId, string $guildId): bool
{
    return (bool) q('SELECT 1 FROM k_managers WHERE user_id = ? AND guild_id = ?', [$userId, $guildId])->fetch();
}

function valid_snowflake($value): bool
{
    return is_string($value) && (bool) preg_match('/^\d{17,20}$/', $value);
}

// ----- Signature des requetes du bot --------------------------------------------------------------------------

function bridge_signature(string $secret, string $time, string $nonce, string $method, string $route, string $body): string
{
    return hash_hmac('sha256', $time . "\n" . $nonce . "\n" . strtoupper($method) . "\n" . $route . "\n" . hash('sha256', $body), $secret);
}

// Verifie la requete du bot et renvoie le corps decode. Toute erreur arrete le script.
function verify_bridge(string $route): array
{
    $secret = (string) cfg('bridge_secret', '');
    if (strlen($secret) < 32) {
        json_out(['error' => 'Secret du pont non configure'], 503);
    }
    $time = $_GET['t'] ?? '';
    $nonce = $_GET['n'] ?? '';
    $sig = $_GET['s'] ?? '';
    if (!is_string($time) || !ctype_digit($time) || !is_string($nonce) || !preg_match('/^[0-9a-f]{16,32}$/', $nonce) || !is_string($sig) || !preg_match('/^[0-9a-f]{64}$/', $sig)) {
        json_out(['error' => 'Signature absente'], 401);
    }
    $raw = file_get_contents('php://input', false, null, 0, 3_000_001);
    if ($raw === false || strlen($raw) > 3_000_000) {
        json_out(['error' => 'Requete trop grosse'], 413);
    }
    $expected = bridge_signature($secret, $time, $nonce, $_SERVER['REQUEST_METHOD'] ?? 'POST', $route, $raw);
    if (!hash_equals($expected, $sig)) {
        json_out(['error' => 'Signature invalide (secret different ?)'], 401);
    }
    if (abs(time() - (int) $time) > K_SIGNATURE_WINDOW) {
        json_out(['error' => 'Horloge trop decalee', 'serverTime' => time()], 401);
    }
    try {
        q('INSERT INTO k_nonces (sig, expires_at) VALUES (?, ?)', [$sig, time() + K_SIGNATURE_WINDOW * 2]);
    } catch (PDOException $e) {
        json_out(['error' => 'Requete deja recue'], 409);
    }
    if ($raw === '') {
        return [];
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        json_out(['error' => 'JSON invalide'], 400);
    }
    return $data;
}


// Reglages des fonctions (tickets, verification, starboard...) : le bot decrit chaque reglage dans le "schema" qu'il envoie avec
// l'etat du serveur. Le site ne connait pas ces reglages a l'avance : il retrouve celui qui est demande dans ce schema, verifie
// la FORME de la valeur, et la transmet. Le bot revérifie tout (droits, existence, limites, Pro) avant d'ecrire.
function schema_field(string $guildId, string $field): ?array
{
    if (strlen($field) > 40 || !preg_match('/^[A-Za-z]+(\.[A-Za-z]+){0,2}$/', $field)) {
        return null;
    }
    $row = q('SELECT data FROM k_guilds WHERE guild_id = ?', [$guildId])->fetch();
    $data = $row ? json_decode($row['data'], true) : null;
    foreach (($data['schema'] ?? []) as $section) {
        foreach (($section['fields'] ?? []) as $spec) {
            if (is_array($spec) && ($spec['key'] ?? null) === $field) {
                return $spec;
            }
        }
    }
    return null;
}

// Retourne [valeur a stocker (string|null), erreur (string|null)].
function schema_value(array $spec, $value): array
{
    $type = $spec['type'] ?? '';
    if ($type === 'bool') {
        return is_bool($value) ? [$value ? '1' : '0', null] : [null, 'Valeur invalide'];
    }
    if ($type === 'int') {
        if (!is_int($value) && !(is_string($value) && preg_match('/^-?\d{1,6}$/', $value))) {
            return [null, 'Nombre entier attendu'];
        }
        $number = (int) $value;
        if ($number < (int) ($spec['min'] ?? 0) || $number > (int) ($spec['max'] ?? 0)) {
            return [null, 'Nombre hors limites'];
        }
        return [(string) $number, null];
    }
    if ($type === 'enum') {
        $allowed = array_column($spec['values'] ?? [], 'value');
        return is_string($value) && in_array($value, $allowed, true) ? [$value, null] : [null, 'Choix invalide'];
    }
    if ($type === 'text') {
        if ($value === null || $value === '') {
            return [null, null];
        }
        $max = min(200, (int) ($spec['max'] ?? 100));
        $length = is_string($value) ? (function_exists('mb_strlen') ? mb_strlen($value) : strlen($value)) : PHP_INT_MAX;
        return $length <= $max ? [$value, null] : [null, 'Texte invalide ou trop long'];
    }
    if (in_array($type, ['role', 'voice', 'category', 'text-channel'], true)) {
        if ($value === null || $value === '') {
            return [null, null];
        }
        return valid_snowflake($value) ? [$value, null] : [null, 'Identifiant invalide'];
    }
    return [null, 'Reglage inconnu'];
}


// ----- Reponses rapides : attente "longue" au lieu de sondages reguliers -----
// Le bot (et le navigateur) laissent leur requete ouverte quelques secondes ; le site la rend DES QU'UN CHANGEMENT ARRIVE.
// Un petit fichier sert de signal entre les requetes (un simple fichier est bien moins couteux qu'une requete SQL toutes les
// 100 ms). Si le fichier ne peut pas etre ecrit, ou ne se voit pas d'une requete a l'autre, la base est verifiee toutes les
// 1,2 s (0,4 s sans fichier) : la reponse est alors un peu moins immediate mais jamais perdue.
const K_WAKE_STEP_US = 120000;
const K_ACTION_MAX_WAIT = 8;

function wake_path(): string
{
    return __DIR__ . '/wake.flag';
}

function wake_signal(): void
{
    @file_put_contents(wake_path(), (string) hrtime(true), LOCK_EX);
}

function wake_token(): string
{
    $value = @file_get_contents(wake_path());
    return $value === false ? '' : $value;
}

function bridge_max_wait(): int
{
    return max(0, min(25, (int) cfg('bridge_wait_max', 15)));
}

// Attend que $ready() devienne vrai (au plus $seconds secondes). Retourne la derniere valeur de $ready().
function wait_until(callable $ready, int $seconds): bool
{
    if ($ready()) {
        return true;
    }
    if ($seconds <= 0) {
        return false;
    }
    @set_time_limit($seconds + 20);
    $end = microtime(true) + $seconds;
    $token = wake_token();
    $dbEvery = is_writable(__DIR__) ? 1.2 : 0.4;
    $nextDb = microtime(true) + $dbEvery;
    while (microtime(true) < $end) {
        usleep(K_WAKE_STEP_US);
        $now = microtime(true);
        $current = wake_token();
        $woken = $current !== $token;
        $token = $current;
        if ($woken || $now >= $nextDb) {
            $nextDb = $now + $dbEvery;
            if ($ready()) {
                return true;
            }
        }
    }
    return false;
}
