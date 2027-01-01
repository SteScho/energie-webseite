# Sicherheit

## Eine Schwachstelle melden

Bitte melde Sicherheitslücken nicht in einem öffentlichen Issue. Öffne auf GitHub im Repository den Reiter „Security“ und wähle „Report a vulnerability“. Die Meldung sehen nur die Betreuer des Projekts.

Hilfreich sind die Versionsnummer (unten auf der Seite „Einstellungen“), die Art der Installation und die Schritte zum Nachstellen. Schicke bitte keine echten Zugangsdaten und keine Datenbank mit.

Das Projekt entsteht in der Freizeit. Eine feste Antwortzeit gibt es nicht. Korrekturen erscheinen nur für die neueste Version.

*Please report vulnerabilities privately via “Report a vulnerability” in the repository's Security tab, not in a public issue. English is fine.*

## Wofür die Anwendung gedacht ist

Sie ist für einen Haushalt im Heimnetz gebaut: ein Passwort, keine Benutzerverwaltung.

- Die Anwendung spricht nur HTTP. Aus dem Internet sollte sie nur über ein VPN oder hinter einem Reverse-Proxy mit HTTPS erreichbar sein.
- Nach 5 Fehlversuchen ist die Anmeldung für die jeweilige Adresse 15 Minuten gesperrt. Hinter einem Reverse-Proxy, und je nach Netzwerkeinstellung auch hinter Docker, haben alle Geräte dieselbe Adresse. Die Sperre trifft dann alle gemeinsam.
- Datenbank und Sicherungsdateien sind nicht verschlüsselt. Aus Zählerständen lässt sich ablesen, wann jemand zu Hause ist. Behandle sie entsprechend.
