#!/bin/bash
set -e
PGDATA=/var/lib/postgresql/data
pg_rewind --target-pgdata="$PGDATA" \
  --source-server="host=replica1 user=postgres password=pass dbname=postgres" --progress
touch "$PGDATA/standby.signal"
echo "primary_conninfo = 'host=replica1 user=replicator password=replpass application_name=old-primary'" >> "$PGDATA/postgresql.auto.conf"