<?php
// SPDX-FileCopyrightText: 2027 Steffen Schoch
// SPDX-License-Identifier: MIT

/**
 * Gemeinsame Grundlage für index.php und api.php: Sicherheitskopfzeilen, Anmeldung, Datenbank,
 * Prüfung der Eingaben und Sicherungen.
 *
 * Die Datei definiert nur Konstanten und Funktionen. Wer sie einbindet, ruft zuerst start_app() auf.
 * Gerechnet wird hier nichts, das macht public/calc.js im Browser.
 *
 * Was die kurzen Spaltennamen (ap, gp, from, …) bedeuten, steht am Anfang von public/calc.js.
 *
 * Ein neues Feld braucht drei Änderungen: TABLES, einen neuen Schritt in db() und das Eingabefeld in fields() in public/app.js.
 */
declare(strict_types=1);
require __DIR__ . '/config.php';
ini_set('display_errors', '0');
date_default_timezone_set('Europe/Berlin');

// Bei jeder Veröffentlichung zusammen mit CHANGELOG.md anpassen
const VERSION = '1.0.0';
define('PW_FILE', DATA_DIR . '/passwort.hash');
define('CODE_FILE', DATA_DIR . '/einrichtungscode.txt');
// SPARTEN haben Abschläge und ein Abrechnungsjahr, TARIFE haben Preise, BEREICHE lassen sich ein- und ausschalten.
const SPARTEN = ['strom', 'gas', 'wasser'];
const TARIFE = ['strom', 'gas', 'wasser', 'pv'];
const BEREICHE = ['strom', 'gas', 'wasser', 'regen', 'pv'];
// „pv“ ist die Einspeisung, „haus“ der Gesamtverbrauch aus PV und Netz, „rhaus“ und „rgarten“ sind Regenwasser
const ZAEHLER = ['strom', 'gas', 'wasser', 'pv', 'haus', 'rhaus', 'rgarten'];
// Erlaubte Felder je Tabelle: Name => Typ. Ein Fragezeichen heißt: darf leer sein.
const TABLES = [
    'readings' => ['s' => 'zaehler', 'd' => 'date', 'v' => 'num', 'neu' => 'num?'],
    'tariffs'  => ['s' => 'tarif', 'from' => 'date', 'name' => 'text?', 'ap' => 'num', 'gp' => 'num', 'ab' => 'num?', 'extra' => 'num?', 'bw' => 'num?', 'z' => 'num?', 'mwst' => 'num?', 'nw' => 'num?', 'flaeche' => 'num?', 'rw' => 'bool?', 'prov' => 'bool'],
    'payments' => ['s' => 'sparte', 'from' => 'date', 'amount' => 'num', 'n' => 'rate'],
    // je: wie oft der Grundpreis im Jahr anfällt (12 oder 1); garantie und laufzeit in Monaten
    'offers'   => ['s' => 'angebot', 'name' => 'text', 'ap' => 'num', 'gp' => 'num', 'je' => 'je', 'bonus' => 'num?', 'garantie' => 'num?', 'laufzeit' => 'num?', 'notiz' => 'text?'],
];
// Zusammen mit dem Bereich eindeutig
const KEYS = ['readings' => 'd', 'tariffs' => 'from', 'payments' => 'from', 'offers' => 'name'];

/** Text für die Ausgabe in HTML ungefährlich machen. */
function h(string $s): string { return htmlspecialchars($s, ENT_QUOTES, 'UTF-8'); }

/**
 * Muss vor jeder Ausgabe laufen: setzt die Sicherheitskopfzeilen, prüft den Datenordner
 * und startet die Sitzung. Sitzungen liegen im Datenordner und halten 30 Tage.
 */
function start_app(): void
{
    header_remove('X-Powered-By');
    header("Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: no-referrer');
    header('Cache-Control: no-store');
    if (!extension_loaded('pdo_sqlite')) stop('Die PHP-Erweiterung pdo_sqlite fehlt.');
    if (!is_dir(DATA_DIR) || !is_writable(DATA_DIR)) stop('Der Datenordner fehlt oder ist für PHP nicht beschreibbar.');
    umask(0077);
    // Zusätzlicher Schutz, falls der Ordner doch einmal unter dem Webverzeichnis liegt
    if (!is_file(DATA_DIR . '/.htaccess')) file_put_contents(DATA_DIR . '/.htaccess', "Require all denied\n");
    if (!is_dir(DATA_DIR . '/sitzungen')) mkdir(DATA_DIR . '/sitzungen', 0700);
    $https = ($_SERVER['HTTPS'] ?? 'off') !== 'off' || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
    $ttl = 30 * 86400;
    ini_set('session.save_path', DATA_DIR . '/sitzungen');
    ini_set('session.gc_maxlifetime', (string)$ttl);
    ini_set('session.gc_probability', '1');
    ini_set('session.gc_divisor', '100');
    ini_set('session.use_strict_mode', '1');
    session_name('energie');
    session_set_cookie_params(['lifetime' => $ttl, 'path' => rtrim(dirname($_SERVER['SCRIPT_NAME']), '/\\') . '/', 'secure' => $https, 'httponly' => true, 'samesite' => 'Strict']);
    session_start();
}

/** Bricht mit einer verständlichen Meldung ab, wenn die Installation nicht stimmt. */
function stop(string $msg): void
{
    http_response_code(500);
    header('Content-Type: text/plain; charset=utf-8');
    exit($msg);
}

/** Einrichtungscode lesen, bei Bedarf neu anlegen. Eine leere Datei (etwa bei voller Platte) gilt nie als Code. */
function setup_code(): string
{
    $code = is_file(CODE_FILE) ? trim((string)file_get_contents(CODE_FILE)) : '';
    if (strlen($code) === 16) return $code;
    $code = bin2hex(random_bytes(8));
    if (file_put_contents(CODE_FILE, $code . "\n", LOCK_EX) !== 17) stop('Der Einrichtungscode lässt sich nicht speichern. Ist auf dem Server noch Platz frei?');
    return $code;
}

/** Schlüssel der Sitzung, der jede Änderung begleiten muss. Fremde Webseiten kennen ihn nicht. */
function csrf(): string { return $_SESSION['csrf'] ??= bin2hex(random_bytes(32)); }
/** Prüft den mitgeschickten Schlüssel. */
function csrf_ok(?string $t): bool { return is_string($t) && hash_equals(csrf(), $t); }

/** Die Sitzung hängt am aktuellen Hash: Nach einem Passwortwechsel gelten alte Sitzungen nicht mehr. */
function logged_in(): bool
{
    return is_file(PW_FILE) && isset($_SESSION['auth']) && hash_equals(hash('sha256', file_get_contents(PW_FILE)), $_SESSION['auth']);
}
/** Meldet die aktuelle Sitzung an. Die neue Sitzungsnummer verhindert, dass eine untergeschobene weiter gilt. */
function log_in(): void
{
    session_regenerate_id(true);
    $_SESSION = ['auth' => hash('sha256', file_get_contents(PW_FILE))];
}

/** Neuen Hash erst vollständig schreiben, dann austauschen */
function set_password(string $pw): void
{
    if (strlen($pw) < 12) throw new InvalidArgumentException('Das Passwort braucht mindestens 12 Zeichen.');
    if (strlen($pw) > 72) throw new InvalidArgumentException('Das Passwort ist zu lang. Möglich sind 72 Zeichen, Umlaute zählen doppelt.');
    $tmp = PW_FILE . '.neu';
    if (file_put_contents($tmp, password_hash($pw, PASSWORD_DEFAULT), LOCK_EX) === false || !rename($tmp, PW_FILE)) throw new RuntimeException('Passwortdatei nicht beschreibbar');
}

/**
 * Verbindung zur Datenbank. Legt sie beim ersten Aufruf an und bringt ältere Fassungen auf den neuesten Stand.
 *
 * Die Fassung steht in „PRAGMA user_version“, derzeit 4. Für eine Änderung am Aufbau kommt ein Schritt
 * „if ($version < 5)“ dazu, der am Ende user_version auf 5 setzt, und die Abfrage vor BEGIN steigt auf „< 5“.
 * Vorhandene Schritte nie ändern, denn bestehende Installationen haben sie schon ausgeführt.
 */
function db(): PDO
{
    static $db = null;
    if ($db) return $db;
    $db = new PDO('sqlite:' . DATA_DIR . '/energie.sqlite');
    $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $db->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    $db->exec('PRAGMA busy_timeout = 5000');
    if ((int)$db->query('PRAGMA user_version')->fetchColumn() < 4) {
        $db->exec('BEGIN IMMEDIATE');
        $version = (int)$db->query('PRAGMA user_version')->fetchColumn();
        if ($version < 1) {
            $db->exec('CREATE TABLE readings (id INTEGER PRIMARY KEY, s TEXT NOT NULL, d TEXT NOT NULL, v REAL NOT NULL, neu REAL, UNIQUE (s, d));
                CREATE TABLE tariffs (id INTEGER PRIMARY KEY, s TEXT NOT NULL, "from" TEXT NOT NULL, name TEXT, ap REAL NOT NULL, gp REAL NOT NULL, ab REAL, extra REAL, bw REAL, z REAL, prov INTEGER NOT NULL DEFAULT 0, UNIQUE (s, "from"));
                CREATE TABLE payments (id INTEGER PRIMARY KEY, s TEXT NOT NULL, "from" TEXT NOT NULL, amount REAL NOT NULL, n INTEGER NOT NULL, UNIQUE (s, "from"));
                CREATE TABLE settings (s TEXT PRIMARY KEY, start TEXT NOT NULL);
                CREATE TABLE attempts (ip TEXT NOT NULL, t INTEGER NOT NULL);');
        }
        if ($version < 2) {
            $db->exec("CREATE TABLE modules (s TEXT PRIMARY KEY, aktiv INTEGER NOT NULL);
                INSERT INTO modules VALUES ('strom', 1), ('gas', 1), ('wasser', 1), ('pv', 0);");
        }
        if ($version < 3) {
            // mwst: Prozent auf Frischwasser und Grundgebühr; nw: Niederschlagswasser je m²; rw: Schmutzwasser auf Regenwasser (leer = offen)
            $db->exec("ALTER TABLE tariffs ADD COLUMN mwst REAL;
                ALTER TABLE tariffs ADD COLUMN nw REAL;
                ALTER TABLE tariffs ADD COLUMN flaeche REAL;
                ALTER TABLE tariffs ADD COLUMN rw INTEGER;
                INSERT OR IGNORE INTO modules VALUES ('regen', 0);");
        }
        if ($version < 4) {
            $db->exec('CREATE TABLE offers (id INTEGER PRIMARY KEY, s TEXT NOT NULL, name TEXT NOT NULL, ap REAL NOT NULL, gp REAL NOT NULL, je INTEGER NOT NULL, bonus REAL, garantie REAL, laufzeit REAL, notiz TEXT, UNIQUE (s, name))');
            $db->exec('PRAGMA user_version = 4');
        }
        $db->exec('COMMIT');
    }
    return $db;
}

/**
 * Prüft einen Wert gegen seinen Typ aus TABLES und gibt ihn bereinigt zurück.
 * @throws InvalidArgumentException mit einer Meldung für die Oberfläche
 */
function clean(string $type, $v)
{
    $opt = substr($type, -1) === '?';
    if ($v === null || $v === '') {
        if ($opt) return null;
        if ($type === 'bool') return 0;
        throw new InvalidArgumentException('Es fehlt eine Angabe.');
    }
    switch (rtrim($type, '?')) {
        case 'zaehler': if (in_array($v, ZAEHLER, true)) return $v; break;
        case 'tarif': if (in_array($v, TARIFE, true)) return $v; break;
        case 'bereich': if (in_array($v, BEREICHE, true)) return $v; break;
        case 'angebot': if (in_array($v, ['strom', 'gas'], true)) return $v; break;
        case 'je': if (in_array($v, [12, 1], true)) return $v; break;
        case 'sparte': if (in_array($v, SPARTEN, true)) return $v; break;
        case 'date': if (is_string($v) && preg_match('/^(\d{4})-(\d\d)-(\d\d)$/D', $v, $m) && checkdate((int)$m[2], (int)$m[3], (int)$m[1]) && $m[1] >= 1900 && $m[1] < 2200) return $v; break;
        case 'num': if ((is_int($v) || is_float($v)) && $v >= 0 && $v <= 1e9) return (float)$v; break;
        case 'rate': if (in_array($v, [12, 11, 6, 4, 3], true)) return $v; break;
        case 'bool': return $v ? 1 : 0;
        case 'text': if (is_string($v) && strlen($v) <= 400 && ($opt || trim($v) !== '')) return trim($v); break;
    }
    throw new InvalidArgumentException('Eine Angabe ist ungültig.');
}

/** Prüft eine Zeile und speichert sie: mit id als Änderung, ohne id als neuen Eintrag. */
function save_row(PDO $db, string $table, array $row): void
{
    $vals = [];
    foreach (TABLES[$table] as $f => $type) $vals[$f] = clean($type, $row[$f] ?? null);
    if ($table === 'tariffs') {
        if ($vals['s'] === 'wasser' && $vals['ab'] === null) throw new InvalidArgumentException('Der Schmutzwasserpreis fehlt.');
        if ($vals['s'] === 'gas' && ($vals['bw'] === null || $vals['z'] === null)) throw new InvalidArgumentException('Brennwert oder Zustandszahl fehlt.');
    }
    $cols = array_map(fn($f) => '"' . $f . '"', array_keys($vals));
    if (!empty($row['id'])) {
        $q = $db->prepare("UPDATE $table SET " . implode(', ', array_map(fn($c) => "$c = ?", $cols)) . ' WHERE id = ?');
        $q->execute([...array_values($vals), (int)$row['id']]);
        if (!$q->rowCount()) throw new InvalidArgumentException('Der Eintrag wurde inzwischen gelöscht. Lade die Seite neu.');
    } else {
        $db->prepare("INSERT INTO $table (" . implode(', ', $cols) . ') VALUES (' . implode(', ', array_fill(0, count($cols), '?')) . ')')->execute(array_values($vals));
    }
}

/** Speichert den Beginn des Abrechnungsjahres (MM-TT) für eine Sparte. */
function save_setting(PDO $db, array $r): void
{
    $s = clean('sparte', $r['s'] ?? null);
    $start = $r['start'] ?? '';
    // 2024 ist ein Schaltjahr. So wird der 29. Februar erkannt und mit eigener Meldung abgelehnt.
    clean('date', '2024-' . (is_string($start) ? $start : ''));
    if ($start === '02-29') throw new InvalidArgumentException('Bitte wähle einen anderen Tag als den 29. Februar.');
    $db->prepare('REPLACE INTO settings (s, start) VALUES (?, ?)')->execute([$s, $start]);
}

/** Ersetzt den gesamten Bestand durch eine Sicherung. Läuft in der Transaktion des Aufrufers. */
function import_all(PDO $db, array $x): void
{
    foreach (array_merge(array_keys(TABLES), ['settings']) as $t) {
        if ($t === 'offers' && !isset($x[$t])) continue; // ältere Sicherung: gespeicherte Angebote bleiben
        if (!is_array($x[$t] ?? null)) throw new InvalidArgumentException('Das ist keine Sicherung dieser Anwendung.');
        $db->exec("DELETE FROM $t");
    }
    foreach (array_keys(TABLES) as $t) foreach ($x[$t] ?? [] as $row) {
        if (!is_array($row)) throw new InvalidArgumentException('Die Sicherung ist beschädigt.');
        unset($row['id']);
        save_row($db, $t, $row);
    }
    foreach ($x['settings'] as $s => $start) save_setting($db, ['s' => $s, 'start' => $start]);
    // Sicherungen der ersten Version kennen noch keine Bereiche; dann bleibt die Auswahl, wie sie ist.
    if (is_array($x['modules'] ?? null)) save_modules($db, $x['modules']);
}

/** Fügt nur hinzu, was es noch nicht gibt. Maßgeblich sind Zähler oder Bereich und Datum, bei Angeboten der Name. */
function import_merge(PDO $db, array $x): array
{
    $n = ['neu' => 0, 'vorhanden' => 0];
    foreach (TABLES as $t => $f) {
        if ($t === 'offers' && !isset($x[$t])) continue;
        if (!is_array($x[$t] ?? null)) throw new InvalidArgumentException('Das ist keine Sicherung dieser Anwendung.');
        $key = KEYS[$t];
        $q = $db->prepare("SELECT 1 FROM $t WHERE s = ? AND \"$key\" = ?");
        foreach ($x[$t] as $row) {
            if (!is_array($row)) throw new InvalidArgumentException('Die Sicherung ist beschädigt.');
            $q->execute([clean($f['s'], $row['s'] ?? null), clean($f[$key], $row[$key] ?? null)]);
            $known = $q->fetchColumn();
            $q->closeCursor();
            if ($known) { $n['vorhanden']++; continue; }
            unset($row['id']);
            save_row($db, $t, $row);
            $n['neu']++;
        }
    }
    $have = $db->query('SELECT s FROM settings')->fetchAll(PDO::FETCH_COLUMN);
    foreach (is_array($x['settings'] ?? null) ? $x['settings'] : [] as $s => $start) if (!in_array($s, $have, true)) save_setting($db, ['s' => $s, 'start' => $start]);
    if (is_array($x['modules'] ?? null)) save_modules($db, array_filter($x['modules']));
    return $n;
}

/** Schaltet Bereiche ein oder aus. Mindestens einer muss eingeschaltet bleiben. */
function save_modules(PDO $db, array $m): void
{
    $q = $db->prepare('UPDATE modules SET aktiv = ? WHERE s = ?');
    foreach ($m as $s => $on) $q->execute([$on ? 1 : 0, clean('bereich', $s)]);
    if (!(int)$db->query('SELECT SUM(aktiv) FROM modules')->fetchColumn()) throw new InvalidArgumentException('Mindestens ein Bereich muss eingeschaltet bleiben.');
}

/** Gesamter Datenstand. Er ist zugleich die Antwort der Schnittstelle und der Inhalt einer Sicherung. */
function state(): array
{
    $out = [];
    foreach (TABLES as $t => $f) {
        $out[$t] = db()->query("SELECT * FROM $t ORDER BY s, \"" . KEYS[$t] . '"')->fetchAll();
        foreach ($out[$t] as &$r) foreach ($r as $k => $v) {
            // PHP 8.0 und älter liefert Zahlen aus SQLite als Text
            $type = rtrim($f[$k] ?? 'int', '?');
            if ($v !== null) $r[$k] = $type === 'num' ? (float)$v : (in_array($type, ['int', 'rate', 'bool', 'je'], true) ? (int)$v : $v);
        }
        unset($r);
    }
    $out['settings'] = (object)db()->query('SELECT s, start FROM settings')->fetchAll(PDO::FETCH_KEY_PAIR);
    $out['modules'] = array_map('intval', db()->query('SELECT s, aktiv FROM modules')->fetchAll(PDO::FETCH_KEY_PAIR));
    return $out;
}

/** Ein Gerät kann sich im eigenen IPv6-Netz beliebig viele Adressen geben, deshalb zählt dort das /64-Netz. */
function client_net(): string
{
    $ip = $_SERVER['REMOTE_ADDR'] ?? '';
    $b = @inet_pton($ip);
    if ($b === false || strlen($b) !== 16) return $ip;
    if (substr($b, 0, 12) === str_repeat("\0", 10) . "\xff\xff") return (string)inet_ntop(substr($b, 12)); // IPv4 in IPv6-Schreibweise
    return inet_ntop(substr($b, 0, 8) . str_repeat("\0", 8)) . '/64';
}

/** Höchstens 5 Fehlversuche je Adresse in 15 Minuten. Der Versuch wird vor der Prüfung gezählt. */
function attempt_allowed(): bool
{
    $ip = client_net();
    db()->exec('BEGIN IMMEDIATE');
    db()->prepare('DELETE FROM attempts WHERE t < ?')->execute([time() - 900]);
    $q = db()->prepare('SELECT COUNT(*) FROM attempts WHERE ip = ?');
    $q->execute([$ip]);
    $ok = (int)$q->fetchColumn() < 5;
    if ($ok) db()->prepare('INSERT INTO attempts VALUES (?, ?)')->execute([$ip, time()]);
    db()->exec('COMMIT');
    return $ok;
}
/** Setzt die gezählten Fehlversuche nach einer erfolgreichen Anmeldung zurück. */
function attempts_clear(): void { db()->prepare('DELETE FROM attempts WHERE ip = ?')->execute([client_net()]); }
