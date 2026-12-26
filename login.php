<?php
// Bouton « Se connecter avec Discord » : envoie la personne chez Discord, qui la renvoie sur callback.php.
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';

$clientId = oauth_client_id();
if ($clientId === null || !bot_online()) {
    fail_page(503, 'La connexion avec Discord n\'est pas disponible en ce moment. Écris k!dashboard au bot en message privé pour obtenir un code.');
}

$secret = bin2hex(random_bytes(32));
set_cookie('kstate', $secret, 600);
header('Cache-Control: no-store');
header('Location: https://discord.com/oauth2/authorize?' . http_build_query([
    'client_id' => $clientId,
    'response_type' => 'code',
    'scope' => 'identify',
    'redirect_uri' => base_url() . '/callback.php',
    'state' => oauth_state($secret),
    'prompt' => 'none',
]), true, 302);
