#!/bin/bash
set -e
psql -v ON_ERROR_STOP=1 -U postgres <<'SQL'
CREATE ROLE replicator WITH REPLICATION LOGIN PASSWORD 'replpass';
CREATE TABLE orders (id bigserial PRIMARY KEY, note text, created_at timestamptz DEFAULT now());
SQL
echo "host replication replicator all scram-sha-256" >> "$PGDATA/pg_hba.conf"