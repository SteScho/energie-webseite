# SPDX-FileCopyrightText: 2027 Steffen Schoch
# SPDX-License-Identifier: MIT
#
# Image mit Apache und PHP. Der Code liegt unter /app, erreichbar ist nur /app/public.
# Alle Daten liegen in /data, das docker-compose.yml als Ordner vom Server einbindet.

FROM php:8.5-apache
ENV ENERGIE_DATA=/data
COPY docker/energie.conf /etc/apache2/sites-available/000-default.conf
COPY docker/start.sh /usr/local/bin/energie-start
COPY src /app/src
COPY public /app/public
RUN chmod 755 /usr/local/bin/energie-start && mkdir /data
VOLUME /data
ENTRYPOINT ["energie-start"]
CMD ["apache2-foreground"]
