<?php
// SPDX-FileCopyrightText: 2027 Steffen Schoch
// SPDX-License-Identifier: MIT
declare(strict_types=1);
require __DIR__ . '/../src/app.php';
start_app();

function out($x, int $code = 200): void
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    exit(json_encode($x, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
}

if (!logged_in()) out(['error' => 'Nicht angemeldet.'], 401);
try {
    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        if (isset($_GET['export'])) header('Content-Disposition: attachment; filename="energie-' . date('Y-m-d') . '.json"');
        out(state());
    }
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') out(['error' => 'Nicht erlaubt.'], 405);
    if (!csrf_ok($_SERVER['HTTP_X_CSRF'] ?? null)) out(['error' => 'Sitzung ungültig.'], 403);
    $in = json_decode((string)file_get_contents('php://input'), true);
    $table = is_array($in) ? ($in['table'] ?? '') : '';
    $op = is_array($in) ? ($in['op'] ?? '') : '';
    if ($op === 'password') {
        $old = $in['old'] ?? null;
        $new = $in['new'] ?? null;
        if (!is_string($old) || !is_string($new)) throw new InvalidArgumentException('Ungültige Anfrage.');
        if (!attempt_allowed()) out(['error' => 'Zu viele Fehlversuche. Bitte warte 15 Minuten.'], 429);
        if (!password_verify($old, (string)file_get_contents(PW_FILE))) throw new InvalidArgumentException('Das bisherige Passwort stimmt nicht.');
        set_password($new);
        attempts_clear();
        // Diese Sitzung bleibt angemeldet, alle anderen werden ungültig.
        session_regenerate_id(true);
        $_SESSION['auth'] = hash('sha256', (string)file_get_contents(PW_FILE));
        out(state());
    }
    if (!is_string($table) || (!isset(TABLES[$table]) && !($table === 'settings' && $op === 'save') && $op !== 'import' && $op !== 'modules')) out(['error' => 'Ungültige Anfrage.'], 400);
    $db = db();
    $db->beginTransaction();
    if ($op === 'import') {
        if (!is_array($in['data'] ?? null)) throw new InvalidArgumentException('Das ist keine Sicherung dieser Anwendung.');
        if (($in['mode'] ?? '') === 'merge') $info = import_merge($db, $in['data']);
        else import_all($db, $in['data']);
    } elseif ($op === 'modules') {
        if (!is_array($in['modules'] ?? null)) throw new InvalidArgumentException('Ungültige Anfrage.');
        save_modules($db, $in['modules']);
    } elseif ($op === 'delete') {
        $db->prepare("DELETE FROM $table WHERE id = ?")->execute([(int)($in['id'] ?? 0)]);
    } elseif ($op === 'save' && is_array($in['items'] ?? null)) {
        foreach ($in['items'] as $row) {
            if (!is_array($row)) throw new InvalidArgumentException('Ungültige Anfrage.');
            $table === 'settings' ? save_setting($db, $row) : save_row($db, $table, $row);
        }
    } else {
        throw new InvalidArgumentException('Ungültige Anfrage.');
    }
    $db->commit();
    out(state() + (isset($info) ? ['info' => $info] : []));
} catch (InvalidArgumentException $e) {
    out(['error' => $e->getMessage()], 400);
} catch (RuntimeException $e) {
    // PDOException gehört auch dazu
    if ($e instanceof PDOException && ($e->errorInfo[1] ?? 0) === 19) out(['error' => $table === 'offers' ? 'Ein Angebot mit diesem Namen gibt es schon.' : 'Für dieses Datum gibt es schon einen Eintrag.'], 409);
    error_log((string)$e);
    out(['error' => 'Der Server konnte nicht speichern. Details stehen im Fehlerprotokoll.'], 500);
}
