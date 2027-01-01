# Energiekosten im Blick

Kleine, selbst gehostete Webseite für Strom, Gas, Wasser, Regenwasser und PV: Zählerstände eintragen, Tarife, Abschläge und Einspeisevergütung mit Gültigkeitsdatum verwalten, Kosten und Verbrauch im Vorjahresvergleich sehen. Jeder Bereich lässt sich unter „Einstellungen“ ein- und ausschalten, die Daten bleiben dabei erhalten. PHP und SQLite, ohne Framework. Die Seite lädt nichts von fremden Servern.

![Übersicht mit Kosten pro Monat und Bewertung der Abschläge](docs/bilder/uebersicht.png)

| PV-Anlage | Angebote vergleichen |
|---|---|
| ![Einspeisung und Eigenverbrauch pro Monat](docs/bilder/pv.png) | ![Zwei Stromangebote neben dem eigenen Tarif](docs/bilder/vergleich.png) |

Alle Bilder zeigen erfundene Werte.

*In English: a small self-hosted web app (PHP and SQLite) to track electricity, gas, water, rainwater and solar feed-in for one household. It compares your meter readings with your tariffs and instalments, shows costs over time and compares supplier offers. The user interface and documentation are in German, and the calculations follow German billing practice. It is meant for your home network, not for the open internet.*

> **Für das Heimnetz gedacht.** Die Anwendung hat ein einziges Passwort und spricht nur HTTP. Stelle sie nicht ungeschützt ins Internet, siehe [SECURITY.md](SECURITY.md).

## Mit Docker starten

Im Ordner dieses Projekts:

```bash
docker compose up -d --build
```

1. `http://<SERVER>:8230/` öffnen. Erst dieser Aufruf erzeugt den Einrichtungscode.
2. Den Code auf dem Server auslesen, im Ordner mit der `docker-compose.yml`:

   ```bash
   docker compose exec energie cat /data/einrichtungscode.txt
   ```

   Er steht auch im Ordner `data/` neben der `docker-compose.yml`, dort brauchst du zum Lesen `sudo`.
3. Den Einrichtungscode eingeben und ein Passwort festlegen (mindestens 12 Zeichen). Gespeichert wird nur der Hash, der Code wird danach gelöscht.
4. Entweder leer beginnen und unter „Tarife und Abschläge“ einen Tarif anlegen, oder unten auf der Seite mit „Sicherung einspielen“ eine JSON-Datei laden.

Ein anderer Port lässt sich in `docker-compose.yml` bei `"8230:80"` einstellen. Docker gibt den Port im ganzen Netz frei, auch an der Firewall `ufw` vorbei.

Alle Daten liegen im Ordner `data/` neben der `docker-compose.yml`, nicht im Image. Der Ordner wird beim ersten Start angelegt und gehört danach dem Nutzer `www-data` (UID 33). `docker compose down` lässt ihn unberührt, auch mit `-v`. Wer den Ordner löscht, löscht alle Daten.

## Mit Beispieldaten ausprobieren

In einer frisch eingerichteten Installation unten auf der Seite „Sicherung einspielen“ wählen und `beispiele/beispieldaten.json` laden. Die Datei enthält zwei Jahre erfundener Zählerstände, dazu Tarife, Abschläge und Angebote.

Spiele sie nicht in eine Installation mit eigenen Daten ein, sonst vermischen sich die Werte oder deine Daten werden ersetzt. Zum Aufräumen nach dem Ausprobieren: `docker compose down`, den Ordner `data/` löschen und neu starten.

## Ohne Docker (Ubuntu mit Apache)

Den Ordner nach `/opt/energie-webseite` legen, dann:

```bash
sudo apt install apache2 libapache2-mod-php php-sqlite3
sudo chown -R root:root /opt/energie-webseite
sudo mkdir -p /opt/energie-webseite/data
sudo chown -R www-data:www-data /opt/energie-webseite/data
sudo chmod 700 /opt/energie-webseite/data
```

Datei `/etc/apache2/conf-available/energie.conf`:

```apache
Alias /energie /opt/energie-webseite/public
<Directory /opt/energie-webseite/public>
    DirectoryIndex index.php
    Require all granted
</Directory>
```

```bash
sudo a2enconf energie
sudo systemctl restart apache2
sudo cat /opt/energie-webseite/data/einrichtungscode.txt   # nach dem ersten Aufruf von http://<SERVER>/energie/
```

Nur `public/` darf über das Web erreichbar sein. Ein anderer Datenordner lässt sich in `src/config.php` oder über die Umgebungsvariable `ENERGIE_DATA` einstellen.

## Betrieb

- **Sichern:** unten auf der Seite „Daten sichern (JSON)“.
- **Wiederherstellen oder umziehen:** „Sicherung einspielen“ und „Alles ersetzen“ wählen. „Ergänzen“ fügt dagegen nur hinzu, was noch fehlt.
- **Passwort ändern:** unter „Einstellungen“. Andere Geräte werden dabei abgemeldet.
- **Passwort vergessen:** `passwort.hash` im Datenordner löschen, mit Docker: `docker compose exec energie rm /data/passwort.hash`. Danach die Seite öffnen und die Einrichtung mit einem neuen Code wiederholen. Die Daten bleiben erhalten.
- **Aktualisieren:** Vorher sichern, dann den Quellcode ersetzen (bei einer Kopie mit Git: `git pull`) und `docker compose up -d --build` ausführen. Die Datenbank wird beim nächsten Aufruf automatisch angepasst. Ohne Docker nur `public/` und `src/` ersetzen.
- **HTTPS:** Die Anwendung selbst spricht nur HTTP. Im Heimnetz geht das Passwort damit unverschlüsselt durchs Netz, also eines verwenden, das sonst nirgends gilt. Aus dem Internet nur hinter einem Reverse-Proxy mit HTTPS erreichbar machen.

## Angebote vergleichen

Unter „Vergleich“ stehen Angebote für Strom und Gas neben dem eigenen Tarif. Gerechnet wird mit dem Verbrauch der letzten 365 Tage oder einer frei gewählten Menge:

- Erstes Jahr = Arbeitspreis mal Verbrauch plus Grundpreis minus Bonus
- Ab dem zweiten Jahr = dasselbe ohne Bonus

Bezug ist der letzte eingetragene eigene Tarif, auch wenn er erst noch beginnt. „Übernehmen“ macht aus einem Angebot einen eigenen Tarif. Der Bonus fließt dabei nicht in Übersicht und Abrechnung ein. Die Preise werden von Hand eingetragen, die Seite fragt keine Vergleichsportale ab.

## Wasser und Regenwasser

Der Wassertarif folgt den Gebühren der Gemeinde: Frischwasser und Grundgebühr (netto mit MwSt.-Satz oder brutto), Schmutzwasser, Niederschlagswasser je m² versiegelter Fläche. Ein optionaler Bereich „Regenwasser“ erfasst eine Zisterne mit je einem Zähler für Haus und Garten. Ob für das Regenwasser im Haus Schmutzwasser berechnet wird, steht im Wassertarif. Als Ersparnis zählt nur das nicht gekaufte Trinkwasser.

## PV

Der Zähler „PV-Einspeisung“ (2.8.0) reicht für Einspeisung und Vergütung. Mit dem Gesamtverbrauch im Haus und dem Netzbezug (Strom, 1.8.0) berechnet die Seite zusätzlich:

- Eigenverbrauch = Gesamtverbrauch minus Netzbezug
- Ersparnis = Eigenverbrauch mal Arbeitspreis des jeweiligen Monats

Die Vergütung wird nicht von den Stromkosten abgezogen, sondern getrennt gezeigt. Steuern bleiben außen vor.

## Aufbau

| Pfad | Inhalt |
|---|---|
| `public/` | Ausgelieferte Dateien; `calc.js` enthält die gesamte Berechnung |
| `src/` | PHP-Code: Anmeldung, Datenbank, Prüfung der Eingaben |
| `data/` | Datenordner, entsteht bei der Installation, in `.gitignore` ausgenommen |
| `beispiele/` | Erfundene Daten zum Ausprobieren |
| `docs/` | Bilder für diese Anleitung |
| `docker/`, `Dockerfile`, `docker-compose.yml` | Container |

Jede Datei beginnt mit einer kurzen Beschreibung, die Funktionen sind kommentiert. Zum Einlesen eignet sich `public/calc.js`: Dort stehen am Anfang auch die Bedeutungen der kurzen Feldnamen wie `ap` oder `gp`.

## Fehler melden

Nenne in einem Issue bitte die Versionsnummer (unten auf der Seite „Einstellungen“) und die Art der Installation. Hänge keine eigene Sicherung an, denn sie enthält deine Verbrauchswerte. Sicherheitslücken bitte vertraulich melden, siehe [SECURITY.md](SECURITY.md). Was sich geändert hat, steht in [CHANGELOG.md](CHANGELOG.md).

## Lizenz

Der Code steht unter der MIT-Lizenz, siehe `LICENSE`. Die Schriften Inter und Inter Tight stehen unter der SIL Open Font License, siehe `public/fonts/`.
