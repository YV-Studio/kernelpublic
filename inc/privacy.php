<?php
// Donnees personnelles : demandes « Mes donnees » (export, suppression, refus du suivi) et messages des formulaires publics.
// Les durees ecrites ici sont celles annoncees dans legal.php : change les deux ensemble.
declare(strict_types=1);

const K_PRIVACY_RESULT_TTL = 900;            // un export prepare pour le navigateur est efface apres 15 minutes
const K_PRIVACY_MAX_PER_HOUR = 20;
const K_MESSAGE_IP_TTL = 86400;              // empreinte de l'adresse IP d'un message : 24 h (anti-abus)
const K_MESSAGE_MAX_PER_DAY = 5;
const K_MESSAGE_CLOSED_TTL = 365 * 86400;    // 12 mois apres la decision
const K_MESSAGE_OPEN_TTL = 730 * 86400;      // 24 mois au plus dans tous les cas
const K_FORM_MIN_SECONDS = 3;
const K_FORM_MAX_SECONDS = 7200;
const K_REPORT_REASONS = [
    'haine' => 'Haine, harcèlement ou menace',
    'mineurs' => 'Exploitation sexuelle de mineurs',
    'vie_privee' => 'Atteinte à la vie privée ou données personnelles diffusées',
    'terrorisme' => 'Apologie du terrorisme ou incitation à la violence',
    'arnaque' => 'Arnaque ou usurpation d\'identité',
    'droits' => 'Contrefaçon ou droit d\'auteur',
    'autre' => 'Autre contenu illégal ou contraire aux conditions d\'utilisation',
];

// Tables ajoutees apres l'installation : creees toutes seules, sans relancer install.php.
function ensure_schema_v3(): void
{
    if (meta_get('schema3')) {
        return;
    }
    foreach (require __DIR__ . '/schema.php' as $sql) {
        db()->exec($sql);
    }
    meta_set('schema3', ['at' => time()]);
}

// ----- Mes donnees -----

function queue_privacy_action(array $session, string $op): int
{
    $userId = (string) $session['user_id'];
    $now = time();
    if (q("SELECT 1 FROM k_actions WHERE user_id = ? AND field = 'privacy' AND status IN ('pending','sent') LIMIT 1", [$userId])->fetch()) {
        json_out(['error' => 'Une demande est déjà en cours. Patiente quelques secondes.'], 429);
    }
    if ((int) q("SELECT COUNT(*) FROM k_actions WHERE user_id = ? AND field = 'privacy' AND created_at >= ?", [$userId, $now - 3600])->fetchColumn() >= K_PRIVACY_MAX_PER_HOUR) {
        json_out(['error' => 'Trop de demandes. Réessaie dans une heure.'], 429);
    }
    q("INSERT INTO k_actions (guild_id, user_id, field, value, created_at) VALUES ('0', ?, 'privacy', ?, ?)", [$userId, $op, $now]);
    return (int) db()->lastInsertId();
}

// Resultat envoye par le bot. La partie du site est ajoutee (export) ou supprimee (suppression) a ce moment.
function finish_privacy_action(int $id, bool $ok, ?string $message, $result, int $now): void
{
    $action = q("SELECT user_id, value FROM k_actions WHERE id = ? AND field = 'privacy' AND status IN ('sent','pending')", [$id])->fetch();
    if (!$action) {
        return;
    }
    if ($ok) {
        $data = is_array($result) ? $result : [];
        if ($action['value'] === 'export') {
            $data = ['exporteLe' => gmdate('c', $now), 'bot' => $data, 'site' => site_user_export($action['user_id'])];
        } elseif ($action['value'] === 'erase') {
            site_user_erase($action['user_id'], $id);
        }
        meta_set('privacy_action:' . $id, $data);
    }
    q('UPDATE k_actions SET status = ?, message = ?, done_at = ? WHERE id = ?', [$ok ? 'done' : 'failed', $message, $now, $id]);
}

function site_user_export(string $userId): array
{
    $date = static fn($t) => $t ? gmdate('c', (int) $t) : null;
    return [
        'connexions' => array_map(static fn($r) => ['nom' => $r['name'], 'avatar' => $r['avatar'], 'expire' => $date($r['expires_at'])],
            q('SELECT name, avatar, expires_at FROM k_sessions WHERE user_id = ?', [$userId])->fetchAll()),
        'serveursQueTuGeres' => q('SELECT guild_id FROM k_managers WHERE user_id = ?', [$userId])->fetchAll(PDO::FETCH_COLUMN),
        'demandesEnvoyeesAuBot' => array_map(static fn($r) => ['serveur' => $r['guild_id'], 'reglage' => $r['field'], 'valeur' => $r['value'], 'etat' => $r['status'], 'date' => $date($r['created_at'])],
            q('SELECT guild_id, field, value, status, created_at FROM k_actions WHERE user_id = ? ORDER BY id', [$userId])->fetchAll()),
        'messagesEnvoyes' => array_map(static fn($r) => ['numero' => (int) $r['id'], 'type' => $r['kind'], 'nom' => $r['name'], 'email' => $r['email'], 'emplacement' => $r['location'], 'message' => $r['message'], 'reponse' => $r['decision'], 'date' => $date($r['created_at'])],
            q('SELECT * FROM k_messages WHERE user_id = ? ORDER BY id', [$userId])->fetchAll()),
    ];
}

// Supprime ce que le site garde sur une personne. Gardes : la liste des serveurs qu'elle gere (droits d'acces, renvoyee par le bot),
// les signalements (suivi d'une procedure) et la demande de suppression en cours ($keepAction), effacee apres 7 jours.
function site_user_erase(string $userId, int $keepAction = 0): void
{
    q("DELETE m FROM k_meta m JOIN k_actions a ON m.k IN (CONCAT('privacy_action:', a.id), CONCAT('voice_action:', a.id)) WHERE a.user_id = ? AND a.id <> ?", [$userId, $keepAction]);
    q("DELETE FROM k_actions WHERE user_id = ? AND id <> ? AND status IN ('done','failed')", [$userId, $keepAction]);
    q('DELETE FROM k_login_codes WHERE user_id = ?', [$userId]);
    q("DELETE FROM k_messages WHERE user_id = ? AND kind = 'contact'", [$userId]);
    if ($keepAction === 0) {
        q('DELETE FROM k_sessions WHERE user_id = ?', [$userId]);
    }
}

function purge_privacy(int $now): void
{
    q("DELETE v FROM k_meta v JOIN k_actions a ON v.k = CONCAT('privacy_action:', a.id) WHERE a.field = 'privacy' AND a.created_at < ?", [$now - K_PRIVACY_RESULT_TTL]);
    q('UPDATE k_messages SET ip_hash = NULL WHERE ip_hash IS NOT NULL AND created_at < ?', [$now - K_MESSAGE_IP_TTL]);
    q('DELETE FROM k_messages WHERE created_at < ? OR (closed_at IS NOT NULL AND closed_at < ?)', [$now - K_MESSAGE_OPEN_TTL, $now - K_MESSAGE_CLOSED_TTL]);
}

// ----- Formulaires publics -----

// Jeton du formulaire : date signee. Il prouve que la page vient de ce site et qu'elle n'a pas ete remplie en une seconde par un robot.
function form_token(): string
{
    $time = (string) time();
    return $time . '.' . hash_hmac('sha256', 'form|' . $time, (string) cfg('bridge_secret', ''));
}

function form_token_error($token): ?string
{
    if (strlen((string) cfg('bridge_secret', '')) < 32) {
        return 'Le formulaire n\'est pas encore configuré. Utilise le profil Discord indiqué sur cette page.';
    }
    if (!is_string($token) || !preg_match('/^(\d{10})\.([0-9a-f]{64})$/', $token, $m)
        || !hash_equals(hash_hmac('sha256', 'form|' . $m[1], (string) cfg('bridge_secret', '')), $m[2])) {
        return 'Formulaire invalide. Recharge la page.';
    }
    $age = time() - (int) $m[1];
    if ($age < K_FORM_MIN_SECONDS) {
        return 'Envoi trop rapide. Attends quelques secondes et renvoie.';
    }
    return $age > K_FORM_MAX_SECONDS ? 'Page ouverte depuis trop longtemps. Renvoie le formulaire.' : null;
}

function same_origin(): bool
{
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    return $origin === '' || rtrim((string) $origin, '/') === base_url();
}

function text_length(string $text): int
{
    return function_exists('mb_strlen') ? mb_strlen($text) : (int) preg_match_all('/./us', $text);
}

// Verifie un message. Retourne [valeurs propres, liste d'erreurs].
function check_message(string $kind, array $input): array
{
    $clean = [];
    $errors = [];
    foreach (['name' => 100, 'email' => 190, 'reason' => 20, 'location' => 500, 'message' => 4000] as $key => $max) {
        $value = $input[$key] ?? '';
        $value = is_string($value) && preg_match('//u', $value) ? trim(str_replace("\0", '', $value)) : '';
        if (text_length($value) > $max) {
            $errors[] = 'Texte trop long (' . $max . ' caractères au plus).';
            $value = kcut($value, $max);
        }
        $clean[$key] = $value;
    }
    $childAbuse = $kind === 'report' && $clean['reason'] === 'mineurs';
    if ($clean['email'] !== '' && !filter_var($clean['email'], FILTER_VALIDATE_EMAIL)) {
        $errors[] = 'Adresse e-mail invalide.';
    }
    if ($kind === 'report') {
        if (!isset(K_REPORT_REASONS[$clean['reason']])) {
            $errors[] = 'Choisis un motif.';
        }
        if (text_length($clean['location']) < 5) {
            $errors[] = 'Indique où se trouve le contenu (lien du message Discord, serveur, salon).';
        }
        if (!$childAbuse && ($clean['name'] === '' || $clean['email'] === '')) {
            $errors[] = 'Indique ton nom et ton adresse e-mail (facultatifs seulement pour l\'exploitation sexuelle de mineurs).';
        }
        if (($input['good_faith'] ?? '') !== '1') {
            $errors[] = 'Confirme que ton signalement est fait de bonne foi.';
        }
    } else {
        $clean['reason'] = '';
        $clean['location'] = '';
    }
    if (text_length($clean['message']) < 20) {
        $errors[] = 'Explique en au moins 20 caractères.';
    }
    return [$clean, $errors];
}

// Enregistre un message et retourne le code de suivi (jamais garde en clair).
function save_message(string $kind, array $clean, ?string $userId): string
{
    $alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    $code = '';
    for ($i = 0; $i < 16; $i++) {
        $code .= $alphabet[random_int(0, strlen($alphabet) - 1)];
    }
    q('INSERT INTO k_messages (kind, code_hash, user_id, name, email, reason, location, message, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
        $kind, hash('sha256', $code), $userId, $clean['name'], $clean['email'], $clean['reason'], $clean['location'], $clean['message'], login_ip_hash(), time(),
    ]);
    return implode('-', str_split($code, 4));
}

function message_rate_limited(): bool
{
    return (int) q('SELECT COUNT(*) FROM k_messages WHERE ip_hash = ? AND created_at >= ?', [login_ip_hash(), time() - 86400])->fetchColumn() >= K_MESSAGE_MAX_PER_DAY
        || (int) q('SELECT COUNT(*) FROM k_messages WHERE created_at >= ?', [time() - 3600])->fetchColumn() >= 60;
}

// Nouveaux messages pas encore annonces au proprietaire du bot (envoyes une fois, sans contenu).
function take_message_notices(): ?array
{
    $rows = q('SELECT id, kind FROM k_messages WHERE notified = 0 LIMIT 50')->fetchAll();
    if (!$rows) {
        return null;
    }
    $ids = array_column($rows, 'id');
    q('UPDATE k_messages SET notified = 1 WHERE id IN (' . implode(',', array_fill(0, count($ids), '?')) . ')', $ids);
    $kinds = array_count_values(array_column($rows, 'kind'));
    return ['contact' => $kinds['contact'] ?? 0, 'report' => $kinds['report'] ?? 0];
}
