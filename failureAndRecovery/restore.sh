#!/bin/bash
set -e
PGDATA=/var/lib/postgresql/data
if [ ! -s "$PGDATA/PG_VERSION" ]; then
  cp -a /backups/base/. "$PGDATA"/
  cat >> "$PGDATA/postgresql.auto.conf" <<EOF
restore_command = 'cp /archive/%f %p'
recovery_target_time = '${RECOVERY_TIME}'
recovery_target_action = 'promote'
EOF
  touch "$PGDATA/recovery.signal"
fi
chown -R postgres:postgres "$PGDATA"; chmod 700 "$PGDATA"
exec gosu postgres postgres -D "$PGDATA"