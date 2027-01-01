<?php
// SPDX-FileCopyrightText: 2027 Steffen Schoch
// SPDX-License-Identifier: MIT

/** Einstellungen für die Installation. */

// Ordner für Datenbank, Passwort-Hash und Sitzungen. Er darf nicht über das Web erreichbar sein
// und muss für PHP beschreibbar sein. Die Umgebungsvariable ENERGIE_DATA hat Vorrang.
define('DATA_DIR', getenv('ENERGIE_DATA') ?: __DIR__ . '/../data');
