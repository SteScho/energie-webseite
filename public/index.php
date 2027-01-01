<?php
// SPDX-FileCopyrightText: 2027 Steffen Schoch
// SPDX-License-Identifier: MIT

/**
 * Einstiegsseite: Ersteinrichtung, Anmeldung und Abmeldung. Nach der Anmeldung liefert sie
 * das Grundgerüst aus src/seite.php, den Rest übernimmt public/app.js.
 */
declare(strict_types=1);
require __DIR__ . '/../src/app.php';
start_app();
$err = '';
$setup = !is_file(PW_FILE);
// Ersteinrichtung: Nur wer die Dateien auf dem Server lesen kann, kennt den Code.
$code = $setup ? setup_code() : '';

// Abgeschickte Formulare: Abmelden, Ersteinrichtung oder Anmelden
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    // Formularfeld als Text. Alles andere, etwa ein Array, zählt als leer.
    $field = fn(string $k): string => is_string($_POST[$k] ?? null) ? $_POST[$k] : '';
    if (!csrf_ok($field('csrf'))) {
        $err = 'Die Seite war zu lange offen. Bitte versuche es noch einmal.';
    } elseif (isset($_POST['logout'])) {
        $_SESSION = [];
        session_regenerate_id(true);
        header('Location: index.php', true, 303);
        exit;
    } elseif (!attempt_allowed()) {
        http_response_code(429);
        $err = 'Zu viele Fehlversuche. Bitte warte 15 Minuten.';
    } elseif ($setup) {
        if (!hash_equals($code, trim($field('code')))) $err = 'Der Einrichtungscode stimmt nicht.';
        elseif ($field('pw') !== $field('pw2')) $err = 'Die beiden Passwörter sind verschieden.';
        else {
            try {
                set_password($field('pw'));
                unlink(CODE_FILE);
            } catch (InvalidArgumentException $e) {
                $err = $e->getMessage();
            }
        }
    } elseif (!password_verify($field('pw'), (string)file_get_contents(PW_FILE))) {
        $err = 'Das Passwort stimmt nicht.';
    }
    if ($err === '') {
        attempts_clear();
        log_in();
        header('Location: index.php', true, 303);
        exit;
    }
}
$in = logged_in();
// Neueste Änderungszeit als Zusatz in der Adresse, damit Browser nach einem Update keine alten Dateien verwenden
$v = (string)max(array_map('filemtime', [__DIR__ . '/app.js', __DIR__ . '/calc.js', __DIR__ . '/style.css']));
?>
<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8">
<title>Energiekosten im Blick</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<?php if ($in): ?><meta name="csrf" content="<?= h(csrf()) ?>">
<?php endif ?><link rel="icon" href="logo.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<link rel="stylesheet" href="style.css?<?= $v ?>">
</head><body>
<?php if ($in): require __DIR__ . '/../src/seite.php'; ?>
<script src="calc.js?<?= $v ?>"></script><script src="app.js?<?= $v ?>"></script>
<?php else: ?>
<main class="login stack0"><img src="logo.svg" width="72" height="72" alt=""><h2>Energiekosten im Blick</h2>
<?php if ($setup): ?><p>Lege ein Passwort fest. Den Einrichtungscode liest du auf dem Server aus<?= getenv('ENERGIE_DATA') ? ', im Ordner mit der <code>docker-compose.yml</code>' : '' ?>:</p>
<p class="note"><code><?= getenv('ENERGIE_DATA') ? 'docker compose exec energie cat ' . h(CODE_FILE) : 'sudo cat ' . h(realpath(CODE_FILE) ?: CODE_FILE) ?></code></p><?php endif ?>
<form method="post" action="index.php" class="stack0"><input type="hidden" name="csrf" value="<?= h(csrf()) ?>">
<?php if ($setup): ?><label>Einrichtungscode<input name="code" required autocomplete="off"></label><?php endif ?>
<label>Passwort<?= $setup ? ' (mindestens 12 Zeichen)' : '' ?><input type="password" name="pw" required autofocus autocomplete="<?= $setup ? 'new' : 'current' ?>-password"></label>
<?php if ($setup): ?><label>Passwort wiederholen<input type="password" name="pw2" required autocomplete="new-password"></label><?php endif ?>
<?php if ($err): ?><p class="err" role="alert"><?= h($err) ?></p><?php endif ?>
<button class="pri"><?= $setup ? 'Einrichten' : 'Anmelden' ?></button></form></main>
<?php endif ?>
</body></html>
