<?php
// Informations legales du site et du bot. Les valeurs se remplissent dans inc/config.php ('legal' => [...]).
// Une information absente n'est jamais inventee : la page le dit, et l'onglet Bot la liste pour le proprietaire du bot.
declare(strict_types=1);

const K_LEGAL_UPDATED = '25 décembre 2026';
const K_LEGAL_PAGES = [
    'mentions' => 'Mentions légales',
    'cgu' => 'Conditions d\'utilisation',
    'confidentialite' => 'Politique de confidentialité',
    'cookies' => 'Cookies',
];

const K_LEGAL_DEFAULTS = [
    'publisher_name' => '',
    'publisher_address' => '',
    'publisher_discord' => '',
    'contact_email' => '',
    'site_host' => '',
    'site_server_country' => '',
    'bot_host' => '',
    'bot_host_country' => '',
];

function legal(string $key)
{
    $values = (array) cfg('legal', []);
    $value = $values[$key] ?? K_LEGAL_DEFAULTS[$key];
    if (is_bool(K_LEGAL_DEFAULTS[$key])) {
        return $value === true;
    }
    $value = trim((string) $value);
    return $value === '' ? K_LEGAL_DEFAULTS[$key] : $value;
}

// Liste, pour le proprietaire du bot, de ce qui reste a completer dans inc/config.php.
function legal_missing(): array
{
    $missing = [];
    if (!filter_var(legal('contact_email'), FILTER_VALIDATE_EMAIL)) {
        $missing[] = 'contact_email : une adresse e-mail de contact publique';
    }
    if (legal('publisher_name') === '') {
        $missing[] = 'publisher_name : nom de l\'éditeur du site';
    }
    if (legal('publisher_address') === '') {
        $missing[] = 'publisher_address : adresse de l\'éditeur';
    }
    if (legal('publisher_discord') === '') {
        $missing[] = 'publisher_discord : lien de ton profil Discord';
    }
    if (legal('site_host') === '') {
        $missing[] = 'site_host : hébergeur du site (nom, adresse, contact)';
    }
    if (legal('site_server_country') === '') {
        $missing[] = 'site_server_country : pays des serveurs du site';
    }
    if (legal('bot_host') === '') {
        $missing[] = 'bot_host : hébergeur du bot (nom, adresse, contact)';
    }
    if (legal('bot_host_country') === '') {
        $missing[] = 'bot_host_country : pays où tourne le bot';
    }
    return $missing;
}

function h($text): string
{
    return htmlspecialchars((string) $text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function legal_footer(): string
{
    $links = '';
    foreach (K_LEGAL_PAGES as $page => $title) {
        $links .= '<a href="legal.php?p=' . $page . '">' . h($title) . '</a>';
    }
    $links .= '<a href="contact.php">Contact</a><a href="contact.php?type=signalement">Signaler un contenu</a>';
    return '<footer class="foot"><nav aria-label="Informations légales">' . $links . '</nav>'
        . '<p>Kernel est un projet indépendant, gratuit, ni créé ni approuvé par Discord.</p></footer>';
}

// Page publique (sans connexion) avec l'apparence du site. Aucun script.
function public_page(string $title, string $html, int $status = 200): void
{
    http_response_code($status);
    security_headers();
    header("Content-Security-Policy: default-src 'none'; style-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    header('Content-Type: text/html; charset=utf-8');
    $v = (string) @filemtime(__DIR__ . '/../assets/app.css');
    echo '<!doctype html><html lang="fr"><head><meta charset="utf-8">'
        . '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">'
        . '<meta name="theme-color" content="#5865f2"><title>' . h($title) . ' - Kernel</title>'
        . '<link rel="stylesheet" href="assets/app.css?v=' . h($v) . '"></head><body>'
        . '<main class="doc"><p class="docnav"><a class="brand" href="./"><b>Kernel</b> Dashboard</a></p><h1>' . h($title) . '</h1>' . $html . '</main>'
        . legal_footer() . '</body></html>';
    exit;
}
