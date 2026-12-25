<?php
// Surveillance du stockage et copie complete vers le bot.
// - Le site mesure ce qu'il occupe (fichiers de htdocs + base MySQL), au plus toutes les 10 minutes.
// - Au-dela du seuil, il PROPOSE la copie au bot (reponse de "sync"). Le bot vient ensuite tout chercher, par morceaux.
// - Rien n'est jamais supprime par le site. inc/config.php (mots de passe) et les sessions ne sont jamais envoyes.
declare(strict_types=1);

const K_EXPORT_CHUNK_MAX = 2097152;        // 2 Mo par morceau de fichier
const K_EXPORT_MAX_FILES = 50000;
const K_EXPORT_RETRY_SECONDS = 3600;       // apres un echec, nouvelle proposition au bout d'1 heure
const K_EXPORT_STALE_SECONDS = 900;        // copie sans nouvelles du bot depuis 15 min : proposee de nouveau
const K_SKIPPED_TABLES = ['k_sessions', 'k_nonces', 'k_login_codes', 'k_login_fail', 'k_messages'];

// Fichiers du CODE du site : jamais supprimes par le nettoyage (en plus de la configuration, des fichiers de l'hebergeur
// et des chemins listes dans storage_keep_paths). Tout le reste est "temporaire" : copie vers le bot, puis suppression.
const K_CODE_FILES = [
    '.htaccess', 'index.php', 'login.php', 'callback.php', 'logout.php', 'api.php', 'bridge.php', 'install.php', 'legal.php', 'contact.php', 'LISEZMOI.txt', 'README.md', 'A-REMPLIR.md', 'LICENSE', '.gitignore',
    'assets/app.js', 'assets/app.css',
    'inc/.htaccess', 'inc/bootstrap.php', 'inc/storage.php', 'inc/schema.php', 'inc/voice.php', 'inc/legal.php', 'inc/privacy.php', 'inc/wake.flag', 'inc/config.php', 'inc/config.sample.php',
];
const K_HOSTING_FILES = ['.htaccess', '.htpasswd', '.user.ini', 'php.ini'];  // reglages de l'hebergeur : a n'importe quelle profondeur
const K_HOSTING_DIRS = ['.well-known', 'cgi-bin'];
const K_CLEANUP_BATCH = 200;
const K_CLEANUP_SECONDS = 20.0;

function meta_get(string $key): ?array
{
    $raw = q('SELECT v FROM k_meta WHERE k = ?', [$key])->fetchColumn();
    $data = $raw === false ? null : json_decode((string) $raw, true);
    return is_array($data) ? $data : null;
}

function meta_set(string $key, array $value): void
{
    q('INSERT INTO k_meta (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [$key, json_encode($value, JSON_UNESCAPED_UNICODE)]);
}

// Mise a niveau automatique des tables deja installees (sans relancer install.php) : la colonne "value" des changements
// passe de 40 a 255 caracteres (raisons des actions du proprietaire). Faite une seule fois.
function ensure_schema_v2(): void
{
    if (meta_get('schema2')) {
        return;
    }
    try {
        db()->exec('ALTER TABLE k_actions MODIFY value VARCHAR(255) NULL');
    } catch (Throwable $e) {
        error_log('kerneldash schema2: ' . $e->getMessage());
    }
    meta_set('schema2', ['at' => time()]);
}

function site_root(): string
{
    return (string) realpath(__DIR__ . '/..');
}

// Fichiers a copier : tout htdocs sauf la configuration (secrets). Liens symboliques ignores.
function export_file_list(int $max = K_EXPORT_MAX_FILES, float $deadline = 0.0): array
{
    $root = site_root();
    $files = [];
    $truncated = false;
    $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::LEAVES_ONLY);
    foreach ($it as $info) {
        if ($info->isLink() || !$info->isFile()) {
            continue;
        }
        $relative = str_replace('\\', '/', substr($info->getPathname(), strlen($root) + 1));
        if ($relative === 'inc/config.php') {
            continue;
        }
        if (count($files) >= $max || ($deadline > 0 && microtime(true) > $deadline)) {
            $truncated = true;
            break;
        }
        $files[] = ['path' => $relative, 'size' => (int) $info->getSize(), 'keep' => cleanup_protected($relative)];
    }
    return [$files, $truncated];
}

// Vrai si ce chemin (relatif a htdocs) ne doit JAMAIS etre supprime.
function cleanup_protected(string $relative): bool
{
    $relative = ltrim(str_replace('\\', '/', $relative), '/');
    if (in_array($relative, K_CODE_FILES, true) || in_array(basename($relative), K_HOSTING_FILES, true)) {
        return true;
    }
    foreach (K_HOSTING_DIRS as $dir) {
        if ($relative === $dir || strpos($relative, $dir . '/') === 0) {
            return true;
        }
    }
    foreach ((array) cfg('storage_keep_paths', []) as $keep) {
        $keep = trim(str_replace('\\', '/', (string) $keep), '/');
        if ($keep !== '' && ($relative === $keep || strpos($relative, $keep . '/') === 0)) {
            return true;
        }
    }
    return false;
}

function export_tables(): array
{
    $tables = db()->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
    return array_values(array_filter($tables, static fn($t) => preg_match('/^[A-Za-z0-9_]+$/', (string) $t) && !in_array($t, K_SKIPPED_TABLES, true)));
}

function export_row_filter(string $table): string
{
    return match ($table) {
        'k_meta' => " WHERE LEFT(k, 13) <> 'voice_action:' AND LEFT(k, 15) <> 'privacy_action:'",
        'k_actions' => " WHERE field NOT IN ('voice', 'privacy')",
        default => '',
    };
}

function db_bytes(): int
{
    return (int) q('SELECT COALESCE(SUM(data_length + index_length), 0) FROM information_schema.tables WHERE table_schema = DATABASE()')->fetchColumn();
}

// Mesure le stockage (au plus toutes les 10 minutes) et renvoie le dernier resultat.
function storage_measure(int $now, bool $force = false): array
{
    $last = meta_get('storage');
    if (!$force && $last && ($now - (int) $last['checkedAt']) < 600) {
        return $last;
    }
    [$files] = export_file_list(1_000_000, microtime(true) + 8.0);
    $fileBytes = 0;
    foreach ($files as $f) {
        $fileBytes += $f['size'];
    }
    // inc/config.php compte dans le stockage meme s'il n'est pas copie.
    $config = @filesize(__DIR__ . '/config.php');
    $fileBytes += $config === false ? 0 : (int) $config;
    $dbBytes = db_bytes();
    $limit = max(1, (int) cfg('storage_limit_mb', 5120)) * 1048576;
    $result = [
        'checkedAt' => $now,
        'fileBytes' => $fileBytes,
        'dbBytes' => $dbBytes,
        'usedBytes' => $fileBytes + $dbBytes,
        'files' => count($files),
        'limitBytes' => $limit,
        'percent' => round(($fileBytes + $dbBytes) / $limit * 100, 1),
    ];
    meta_set('storage', $result);
    return $result;
}

// Appele a chaque synchro du bot. Renvoie la proposition de copie a transmettre au bot, ou null.
function storage_tick(int $now): ?array
{
    $storage = storage_measure($now);
    $threshold = $storage['limitBytes'] * max(1, min(100, (int) cfg('storage_alert_percent', 90))) / 100;
    $near = $storage['usedBytes'] >= $threshold;
    $export = meta_get('export');
    $cooldown = max(1, (int) cfg('storage_export_cooldown_hours', 168)) * 3600;

    if ($near) {
        $offer = false;
        if (!$export || $export['state'] === 'cancelled') {
            $offer = true;
        } elseif ($export['state'] === 'done' && $now - (int) $export['finishedAt'] >= $cooldown) {
            $offer = true;
        } elseif ($export['state'] === 'failed' && $now - (int) $export['finishedAt'] >= K_EXPORT_RETRY_SECONDS) {
            $offer = true;
        } elseif ($export['state'] === 'running' && $now - (int) ($export['heartbeat'] ?? 0) > K_EXPORT_STALE_SECONDS) {
            $export['state'] = 'offered'; // le bot s'est arrete en route : il reprendra la copie la ou il l'avait laissee
            meta_set('export', $export);
        }
        if ($offer) {
            $export = ['id' => bin2hex(random_bytes(8)), 'state' => 'offered', 'offeredAt' => $now];
            meta_set('export', $export);
        }
    } elseif ($export && $export['state'] === 'offered') {
        $export['state'] = 'cancelled'; // la place a ete liberee entre-temps
        meta_set('export', $export);
        $export = null;
    }

    if ($export && $export['state'] === 'offered') {
        return ['id' => $export['id'], 'usedBytes' => $storage['usedBytes'], 'limitBytes' => $storage['limitBytes'], 'percent' => $storage['percent'], 'files' => $storage['files']];
    }
    return null;
}

// Copie de TEST demandee par le bot (k!testbackup site) : suivie a part, elle ne touche jamais l'etat de la vraie copie.
function export_key(array $body): string
{
    return !empty($body['test']) ? 'export_test' : 'export';
}

// Le bot propose lui-meme une copie (test) : le site cree l'offre tout de suite, sans seuil ni delai.
function export_request(int $now): array
{
    $storage = storage_measure($now, true);
    $export = ['id' => bin2hex(random_bytes(8)), 'state' => 'offered', 'offeredAt' => $now, 'test' => true];
    meta_set('export_test', $export);
    return ['ok' => true, 'offer' => ['id' => $export['id'], 'usedBytes' => $storage['usedBytes'], 'limitBytes' => $storage['limitBytes'], 'percent' => $storage['percent'], 'files' => $storage['files']]];
}

// Verifie que la requete concerne la copie en cours.
function export_require_active(array $body): array
{
    $export = meta_get(export_key($body));
    $id = $body['id'] ?? '';
    if (!$export || !is_string($id) || !hash_equals((string) $export['id'], $id) || !in_array($export['state'], ['offered', 'running'], true)) {
        json_out(['error' => 'Copie inconnue ou terminee'], 409);
    }
    return $export;
}

function export_heartbeat(array $export, int $now, array $body): void
{
    $export['state'] = 'running';
    $export['startedAt'] = $export['startedAt'] ?? $now;
    $export['heartbeat'] = $now;
    meta_set(export_key($body), $export);
}

function export_manifest(array $body, int $now): array
{
    $export = export_require_active($body);
    @set_time_limit(25);
    [$files, $truncated] = export_file_list(K_EXPORT_MAX_FILES, microtime(true) + 15.0);
    $tables = [];
    $schemas = [];
    foreach (export_tables() as $table) {
        $filter = export_row_filter($table);
        $tables[] = ['name' => $table, 'rows' => (int) q("SELECT COUNT(*) FROM `$table`$filter")->fetchColumn()];
        $create = db()->query("SHOW CREATE TABLE `$table`")->fetch(PDO::FETCH_NUM);
        $schemas[$table] = (string) ($create[1] ?? '');
    }
    export_heartbeat($export, $now, $body);
    return ['ok' => true, 'files' => $files, 'truncated' => $truncated, 'tables' => $tables, 'schemas' => $schemas, 'chunkBytes' => K_EXPORT_CHUNK_MAX, 'cleanup' => (bool) cfg('storage_cleanup_after_copy', true)];
}

function export_chunk(array $body, int $now): array
{
    $export = export_require_active($body);
    $relative = $body['path'] ?? '';
    $offset = $body['offset'] ?? 0;
    $length = $body['length'] ?? K_EXPORT_CHUNK_MAX;
    if (!is_string($relative) || $relative === '' || strpos($relative, "\0") !== false || !is_int($offset) || $offset < 0 || !is_int($length) || $length < 1) {
        json_out(['error' => 'Parametres invalides'], 400);
    }
    $length = min($length, K_EXPORT_CHUNK_MAX);
    $root = site_root();
    $real = realpath($root . '/' . $relative);
    // Le fichier doit etre DANS le site, ne pas etre la configuration, et ne pas etre un lien.
    if ($real === false || strpos($real, $root . DIRECTORY_SEPARATOR) !== 0 || !is_file($real) || is_link($root . '/' . $relative) || $real === $root . DIRECTORY_SEPARATOR . 'inc' . DIRECTORY_SEPARATOR . 'config.php') {
        json_out(['error' => 'Fichier refuse ou introuvable'], 404);
    }
    $handle = @fopen($real, 'rb');
    if ($handle === false) {
        json_out(['error' => 'Fichier illisible'], 500);
    }
    $size = (int) filesize($real);
    fseek($handle, $offset);
    $data = $offset >= $size ? '' : (string) fread($handle, $length);
    fclose($handle);
    export_heartbeat($export, $now, $body);
    return ['ok' => true, 'data' => base64_encode($data), 'sha256' => hash('sha256', $data), 'bytes' => strlen($data), 'eof' => $offset + strlen($data) >= $size, 'size' => $size];
}

function export_rows(array $body, int $now): array
{
    $export = export_require_active($body);
    $table = $body['table'] ?? '';
    $offset = $body['offset'] ?? 0;
    if (!is_string($table) || !in_array($table, export_tables(), true) || !is_int($offset) || $offset < 0) {
        json_out(['error' => 'Parametres invalides'], 400);
    }
    $rows = [];
    $bytes = 0;
    $cut = false;
    $filter = export_row_filter($table);
    foreach (q("SELECT * FROM `$table`$filter ORDER BY 1 LIMIT 100 OFFSET $offset")->fetchAll() as $row) {
        $size = strlen((string) json_encode($row, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE));
        if ($rows && $bytes + $size > 1_500_000) {
            $cut = true; // page trop lourde : la suite viendra a la page suivante
            break;
        }
        $rows[] = $row;
        $bytes += $size;
    }
    export_heartbeat($export, $now, $body);
    return ['ok' => true, 'rows' => $rows, 'count' => count($rows), 'done' => !$cut && count($rows) < 100];
}

// Nettoyage apres copie : ne supprime QUE des fichiers que le bot a deja recus ET dont l'empreinte SHA-256 est identique
// a celle du fichier actuel (rien de modifie entre-temps). Le code du site, la configuration et les fichiers de
// l'hebergeur sont intouchables. dryRun : compte ce qui serait supprime, sans rien supprimer.
function export_cleanup(array $body, int $now): array
{
    export_require_active($body);
    @set_time_limit(40);
    $root = site_root();
    $dry = !empty($body['dryRun']);
    $deadline = microtime(true) + K_CLEANUP_SECONDS;

    if (!empty($body['finish'])) {
        $removedDirs = 0;
        if (!$dry) {
            // Dossiers devenus vides (jamais ceux qui contiennent du code, de l'hebergeur ou un chemin garde).
            $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
            foreach ($it as $info) {
                if ($info->isDir() && !$info->isLink()) {
                    $relative = str_replace('\\', '/', substr($info->getPathname(), strlen($root) + 1));
                    $keepDir = false;
                    foreach (array_merge(K_CODE_FILES, K_HOSTING_DIRS, array_map('strval', (array) cfg('storage_keep_paths', []))) as $kept) {
                        $kept = trim(str_replace('\\', '/', $kept), '/');
                        if ($kept !== '' && ($kept === $relative || strpos($kept, $relative . '/') === 0 || strpos($relative, $kept . '/') === 0)) {
                            $keepDir = true;
                            break;
                        }
                    }
                    if (!$keepDir && @rmdir($info->getPathname())) {
                        $removedDirs++;
                    }
                }
            }
            // Donnees temporaires de la base (rien de precieux) : sessions expirees, signatures anciennes, demandes de rafraichissement.
            q('DELETE FROM k_sessions WHERE expires_at < ?', [$now]);
            q('DELETE FROM k_nonces WHERE expires_at < ?', [$now]);
            q('DELETE FROM k_refresh');
        }
        $storage = storage_measure($now, true);
        return ['ok' => true, 'removedDirs' => $removedDirs, 'usedBytes' => $storage['usedBytes'], 'percent' => $storage['percent']];
    }

    $files = $body['files'] ?? [];
    if (!is_array($files) || count($files) > K_CLEANUP_BATCH) {
        json_out(['error' => 'Liste de fichiers invalide'], 400);
    }
    $processed = 0;
    $deleted = 0;
    $freed = 0;
    $kept = [];
    foreach ($files as $entry) {
        if (microtime(true) > $deadline) {
            break; // le bot renverra la suite
        }
        $processed++;
        $relative = is_array($entry) ? ($entry['path'] ?? '') : '';
        $size = is_array($entry) ? ($entry['size'] ?? -1) : -1;
        $sha = is_array($entry) ? ($entry['sha256'] ?? '') : '';
        if (!is_string($relative) || $relative === '' || strpos($relative, "\0") !== false || !is_int($size) || !is_string($sha) || !preg_match('/^[0-9a-f]{64}$/', $sha)) {
            $kept[] = ['path' => is_string($relative) ? $relative : '?', 'reason' => 'demande invalide'];
            continue;
        }
        if (cleanup_protected($relative)) {
            $kept[] = ['path' => $relative, 'reason' => 'protege'];
            continue;
        }
        $path = $root . '/' . $relative;
        $real = realpath($path);
        if ($real === false || strpos($real, $root . DIRECTORY_SEPARATOR) !== 0 || !is_file($real) || is_link($path)) {
            $kept[] = ['path' => $relative, 'reason' => 'introuvable'];
            continue;
        }
        clearstatcache(true, $real);
        $mtime = (int) filemtime($real);
        if ((int) filesize($real) !== $size || !hash_equals($sha, (string) hash_file('sha256', $real))) {
            $kept[] = ['path' => $relative, 'reason' => 'different de la copie du bot'];
            continue;
        }
        clearstatcache(true, $real);
        if ((int) filemtime($real) !== $mtime) {
            $kept[] = ['path' => $relative, 'reason' => 'modifie pendant la verification'];
            continue;
        }
        if (!$dry && !@unlink($real)) {
            $kept[] = ['path' => $relative, 'reason' => 'suppression impossible'];
            continue;
        }
        $deleted++;
        $freed += $size;
    }
    return ['ok' => true, 'processed' => $processed, 'deleted' => $deleted, 'freedBytes' => $freed, 'kept' => array_slice($kept, 0, 50), 'keptCount' => count($kept), 'dryRun' => $dry];
}

function export_done(array $body, int $now): array
{
    $export = meta_get(export_key($body));
    $id = $body['id'] ?? '';
    if (!$export || !is_string($id) || !hash_equals((string) $export['id'], $id)) {
        json_out(['error' => 'Copie inconnue'], 409);
    }
    $export['state'] = !empty($body['ok']) ? 'done' : 'failed';
    $export['finishedAt'] = $now;
    $export['files'] = (int) ($body['files'] ?? 0);
    $export['bytes'] = (int) ($body['bytes'] ?? 0);
    $export['skipped'] = (int) ($body['skipped'] ?? 0);
    $export['cleanedFiles'] = (int) ($body['cleanedFiles'] ?? 0);
    $export['freedBytes'] = (int) ($body['freedBytes'] ?? 0);
    $export['message'] = kcut((string) ($body['message'] ?? ''), 250);
    meta_set(export_key($body), $export);
    return ['ok' => true];
}
