#!/bin/bash
set -e
PGDATA=/var/lib/postgresql/data
if [ ! -s "$PGDATA/PG_VERSION" ]; then
  until PGPASSWORD=replpass gosu postgres pg_basebackup -h "$PRIMARY_HOST" -U replicator \
      -D "$PGDATA" -R -X stream -C -S "${REPLICA_NAME}_slot"; do
    echo "waiting for primary..."; rm -rf "$PGDATA"/*; sleep 2
  done
  echo "primary_conninfo = 'host=$PRIMARY_HOST user=replicator password=replpass application_name=${REPLICA_NAME}'" >> "$PGDATA/postgresql.auto.conf"
fi
chown -R postgres:postgres "$PGDATA"; chmod 700 "$PGDATA"
exec gosu postgres postgres -D "$PGDATA" -c wal_level=replica -c max_wal_senders=10 \
  -c archive_mode=on -c archive_timeout=30 \
  -c "archive_command=test ! -f /archive/%f && cp %p /archive/%f" -c wal_log_hints=on