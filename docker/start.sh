#!/bin/sh
# SPDX-FileCopyrightText: 2027 Steffen Schoch
# SPDX-License-Identifier: MIT
# Ein eingebundener Ordner gehört zunächst dem Host-Nutzer oder root. PHP läuft als www-data.
set -e
chown -R www-data:www-data /data
chmod 755 /data
exec docker-php-entrypoint "$@"
