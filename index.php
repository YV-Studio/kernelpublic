<?php
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/legal.php';
security_headers();
header("Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' https://cdn.discordapp.com data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
header('Content-Type: text/html; charset=utf-8');
$v = (string) max((int) @filemtime(__DIR__ . '/assets/app.js'), (int) @filemtime(__DIR__ . '/assets/app.css'));
?>
<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#5865f2">
<meta name="robots" content="noindex">
<title>Kernel - Tableau de bord</title>
<link rel="stylesheet" href="assets/app.css?v=<?= htmlspecialchars($v, ENT_QUOTES) ?>">
</head>
<body>
<div id="root"><noscript><div class="center"><div><h1>Kernel Dashboard</h1><p class="sub">Active JavaScript pour utiliser le tableau de bord. Les pages légales et le contact fonctionnent sans.</p></div></div></noscript></div>
<?= legal_footer() ?>
<div class="toast" id="toast"></div>
<script src="assets/app.js?v=<?= htmlspecialchars($v, ENT_QUOTES) ?>"></script>
</body>
</html>
