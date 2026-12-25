<?php
declare(strict_types=1);

const K_VOICE_REQUEST_TTL = 45;
const K_VOICE_RESULT_TTL = 120;

// Le serveur web identifie la session. Le bot décide qui possède le vocal en direct.
function queue_voice_action(array $session, array $body): int
{
    $op = $body['op'] ?? '';
    $roomId = $body['roomId'] ?? null;
    $guildId = $body['guildId'] ?? null;
    $data = $body['data'] ?? [];
    $ops = ['listRooms', 'settings', 'mode', 'status', 'media', 'list', 'transfer', 'purge', 'disconnect', 'save', 'load', 'reset', 'clearSaves'];
    if (!is_string($op) || !in_array($op, $ops, true) || !is_array($data)) {
        json_out(['error' => 'Action vocale invalide'], 400);
    }
    if ($op !== 'listRooms' && (!valid_snowflake($guildId) || !valid_snowflake($roomId))) {
        json_out(['error' => 'Salon invalide'], 400);
    }

    $userId = (string) $session['user_id'];
    $now = time();
    $pdo = db();
    $pdo->beginTransaction();
    try {
        q('SELECT id FROM k_sessions WHERE id = ? FOR UPDATE', [$session['id']])->fetch();
        $waiting = q(
            "SELECT id FROM k_actions WHERE user_id = ? AND field = 'voice' AND status IN ('pending', 'sent') AND created_at >= ? LIMIT 1",
            [$userId, $now - K_VOICE_REQUEST_TTL]
        )->fetch();
        if ($waiting) {
            $pdo->rollBack();
            json_out(['error' => 'Une demande vocale est déjà en cours. Réessaie dans quelques secondes.'], 429);
        }
        q(
            "INSERT INTO k_actions (guild_id, user_id, field, created_at) VALUES (?, ?, 'voice', ?)",
            [$op === 'listRooms' ? '0' : $guildId, $userId, $now]
        );
        $id = (int) $pdo->lastInsertId();
        q('INSERT INTO k_meta (k, v) VALUES (?, ?)', [
            'voice_action:' . $id,
            json_encode(['op' => $op, 'roomId' => $roomId, 'data' => (object) $data], JSON_THROW_ON_ERROR),
        ]);
        $pdo->commit();
        return $id;
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
}

function finish_voice_action(int $id, bool $ok, ?string $message, $result, int $now): void
{
    $pdo = db();
    $pdo->beginTransaction();
    try {
        $update = q(
            "UPDATE k_actions SET status = ?, message = ?, done_at = ? WHERE id = ? AND field = 'voice' AND status = 'sent' AND created_at >= ?",
            [$ok ? 'done' : 'failed', $message, $now, $id, $now - K_VOICE_RESULT_TTL]
        );
        if ($update->rowCount()) {
            $response = $ok && is_array($result) && isset($result['rooms']) && is_array($result['rooms'])
                ? json_encode($result, JSON_INVALID_UTF8_SUBSTITUTE)
                : null;
            q('UPDATE k_meta SET v = ? WHERE k = ?', [
                is_string($response) && strlen($response) <= 128_000 ? $response : '{}',
                'voice_action:' . $id,
            ]);
        }
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }
}

function expire_voice_actions(int $now): void
{
    q(
        "UPDATE k_actions SET status = 'failed', message = 'Demande vocale expirée. Actualise le panneau.' WHERE field = 'voice' AND status IN ('pending', 'sent') AND created_at < ?",
        [$now - K_VOICE_REQUEST_TTL]
    );
    q(
        "DELETE a, v FROM k_actions a LEFT JOIN k_meta v ON v.k = CONCAT('voice_action:', a.id) WHERE a.field = 'voice' AND a.created_at < ?",
        [$now - K_VOICE_RESULT_TTL]
    );
}
