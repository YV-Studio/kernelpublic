<?php
// Installation et diagnostic : cree les tables, verifie l'hebergement, propose un secret.
// Ouvre install.php?token=<install_token>. SUPPRIME ce fichier du site quand tout est vert.
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
security_headers();
header('Content-Type: text/html; charset=utf-8');

$token = (string) cfg('install_token', '');
$given = $_GET['token'] ?? '';
if (strlen($token) < 12 || !is_string($given) || !hash_equals($token, $given)) {
    fail_page(403, 'Acces refuse. Mets un install_token d\'au moins 12 caracteres dans inc/config.php puis ouvre install.php?token=...');
}

$checks = [];
$add = static function (string $label, bool $ok, string $detail = '') use (&$checks): void {
    $checks[] = [$label, $ok, $detail];
};

$add('PHP ' . PHP_VERSION, version_compare(PHP_VERSION, '7.4.0', '>='), 'PHP 7.4 ou plus recent requis');
$add('Extension PDO MySQL', extension_loaded('pdo_mysql'));
$add('base_url en https', is_https(), 'Active le SSL gratuit dans le panneau InfinityFree, puis mets https:// dans base_url');
$add('Secret du pont (32 caracteres minimum)', strlen((string) cfg('bridge_secret', '')) >= 32);

try {
    foreach (require __DIR__ . '/inc/schema.php' as $sql) {
        db()->exec($sql);
    }
    $tables = db()->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
    $add('Base de donnees et tables (' . count($tables) . ')', count($tables) >= 11);
} catch (Throwable $e) {
    $add('Base de donnees', false, $e->getMessage());
}

$redirect = base_url() . '/callback.php';
$suggest = bin2hex(random_bytes(32));
?>
<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Installation</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:680px;margin:30px auto;padding:0 16px}li{margin:6px 0}code{background:#8883;padding:2px 6px;border-radius:5px;word-break:break-all}.ok{color:#1f9d63}.ko{color:#d64545}</style></head><body>
<h2>Kernel Dashboard : installation</h2>
<ul>
<?php foreach ($checks as [$label, $ok, $detail]): ?>
<li class="<?= $ok ? 'ok' : 'ko' ?>"><?= $ok ? 'OK' : 'A CORRIGER' ?> - <?= htmlspecialchars($label, ENT_QUOTES) ?><?= !$ok && $detail !== '' ? ' <small>(' . htmlspecialchars($detail, ENT_QUOTES) . ')</small>' : '' ?></li>
<?php endforeach; ?>
</ul>
<h3>Reste a faire</h3>
<ol>
<li>Connexion : ecris <code>k!dashboard</code> au bot en message prive, il te donne un code a taper sur le site. Pour avoir aussi le bouton « Se connecter avec Discord » : ajoute <code><?= htmlspecialchars($redirect, ENT_QUOTES) ?></code> dans le portail Discord &gt; OAuth2 &gt; Redirects, puis mets le Client Secret dans <code>DISCORD_CLIENT_SECRET</code> du .env du bot.</li>
<li>Secret propose (a coller dans <code>bridge_secret</code> de inc/config.php ET dans <code>DASHBOARD_API_SECRET</code> du .env du bot) : <code><?= $suggest ?></code></li>
<li>Dans le .env du bot : <code>DASHBOARD_API_URL=<?= htmlspecialchars(base_url(), ENT_QUOTES) ?></code></li>
<li>Redemarre le bot, puis lance <code>npm run dashtest</code> (ou regarde les logs du bot).</li>
<li><b>Supprime install.php du site.</b></li>
</ol>
</body></html>
