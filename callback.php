<?php
// Retour de Discord apres la connexion. Le site ne garde ni jeton, ni liste de serveurs : seulement l'identite (scope "identify").
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';

if (!cfg('login_oauth', false)) {
    fail_page(404, 'La connexion par Discord est desactivee sur ce site. Ecris k!dashboard au bot en message prive pour obtenir un code de connexion.');
}

function discord_request(string $url, array $options): array
{
    $ch = curl_init($url);
    curl_setopt_array($ch, $options + [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 12,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_USERAGENT => 'DiscordBot (https://github.com/YV-Studio/kernelpublic, ' . K_VERSION . ')',
    ]);
    $body = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $error = curl_error($ch);
    curl_close($ch);
    if ($body === false) {
        fail_page(502, 'Le site ne parvient pas a joindre Discord (' . $error . '). Reessaie dans une minute.');
    }
    $data = json_decode((string) $body, true);
    if (!is_array($data)) {
        // Discord (ou Cloudflare devant lui) peut refuser les adresses d'hebergements gratuits tres sollicites.
        fail_page(502, 'Reponse inattendue de Discord (HTTP ' . $status . '). Reessaie dans une minute.');
    }
    return [$status, $data];
}

$code = $_GET['code'] ?? '';
$state = $_GET['state'] ?? '';
$expected = $_COOKIE['kstate'] ?? '';
set_cookie('kstate', '', 0);

if (isset($_GET['error'])) {
    fail_page(400, 'Connexion annulee.');
}
if (!is_string($code) || $code === '' || !is_string($state) || !is_string($expected) || $expected === '' || !hash_equals($expected, $state)) {
    fail_page(400, 'Connexion refusee (etat invalide). Reessaie depuis la page d\'accueil.');
}

[$status, $token] = discord_request('https://discord.com/api/v10/oauth2/token', [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => http_build_query([
        'client_id' => cfg('discord_client_id'),
        'client_secret' => cfg('discord_client_secret'),
        'grant_type' => 'authorization_code',
        'code' => $code,
        'redirect_uri' => base_url() . '/callback.php',
    ]),
    CURLOPT_HTTPHEADER => ['Content-Type: application/x-www-form-urlencoded'],
]);
if (empty($token['access_token']) || !is_string($token['access_token'])) {
    fail_page(400, 'Connexion refusee par Discord. Verifie le Client Secret et l\'adresse de retour dans le portail developpeur.');
}

[$status, $user] = discord_request('https://discord.com/api/v10/users/@me', [
    CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $token['access_token']],
]);
if (!valid_snowflake($user['id'] ?? null)) {
    fail_page(400, 'Profil Discord illisible.');
}

// Le jeton ne sert qu'une fois : on le revoque tout de suite, rien n'est conserve.
discord_request('https://discord.com/api/v10/oauth2/token/revoke', [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => http_build_query([
        'client_id' => cfg('discord_client_id'),
        'client_secret' => cfg('discord_client_secret'),
        'token' => $token['access_token'],
        'token_type_hint' => 'access_token',
    ]),
    CURLOPT_HTTPHEADER => ['Content-Type: application/x-www-form-urlencoded'],
]);

create_session($user);
header('Location: /', true, 302);
