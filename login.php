<?php
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';

if (!cfg('login_oauth', false)) {
    fail_page(404, 'La connexion par Discord est desactivee sur ce site. Ecris k!dashboard au bot en message prive pour obtenir un code de connexion.');
}

if (cfg('discord_client_id', '') === '' || cfg('discord_client_secret', '') === '') {
    fail_page(503, 'Connexion Discord pas encore configuree (discord_client_id et discord_client_secret dans inc/config.php).');
}

$state = bin2hex(random_bytes(16));
set_cookie('kstate', $state, 600);
$query = http_build_query([
    'client_id' => cfg('discord_client_id'),
    'response_type' => 'code',
    'scope' => 'identify',
    'redirect_uri' => base_url() . '/callback.php',
    'state' => $state,
    'prompt' => 'none',
]);
header('Location: https://discord.com/oauth2/authorize?' . $query, true, 302);
