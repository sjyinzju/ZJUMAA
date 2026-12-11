#!/bin/sh
set -eu
cd /srv/zjumaa
umask 077
exec 9>backups/.lock
flock -n 9 || exit 0
work=$(mktemp -d /srv/zjumaa/backups/.backup.XXXXXX)
restart=0
cleanup() {
    if [ "$restart" -eq 1 ]; then docker compose start api; fi
    rm -rf -- "$work"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
if [ -n "$(docker compose ps --status running -q api)" ]; then
    restart=1
    docker compose stop api
fi
docker compose exec -T db pg_dump -U zjumaa -d zjumaa -Fc --exclude-table-data=public.sessions > "$work/database.dump"
tar -cf "$work/uploads.tar" uploads
if [ "$restart" -eq 1 ]; then docker compose start api; restart=0; fi
tar -czf "$work/bundle.tar.gz" -C "$work" database.dump uploads.tar
mv -f -- "$work/bundle.tar.gz" backups/latest.tar.gz
