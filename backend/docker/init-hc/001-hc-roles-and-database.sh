#!/bin/bash
# Hospitality Core — cluster bootstrap (runs ONCE, only on an empty data
# directory, via the official postgres image's /docker-entrypoint-initdb.d).
#
# One parameterized script for every Hospitality Core Postgres cluster
# (development, disposable shadow, disposable integration-test). Added after
# the 2026-10-11 incident in which a Prisma shadow-database URL pointed at
# the dev database's own superuser connection and Prisma wiped it.
#
# Required env (all supplied by docker-compose.yml from backend/.env —
# never hardcoded here):
#   HC_DB_NAME            database to create (e.g. hospitality_core_dev)
#   HC_ENVIRONMENT        development | disposable-shadow | disposable-test
#   HC_MIGRATOR_ROLE      login role that runs Prisma migrations
#   HC_MIGRATOR_PASSWORD
#   HC_APP_USER_PASSWORD  password for app_user (the runtime role; the
#                         committed migrations GRANT to this exact name)
#
# What it guarantees:
#   * The migrator is NOT a superuser. On a 'development' database the
#     database AND its public schema are owned by the cluster superuser, so
#     the migrator cannot DROP DATABASE or DROP SCHEMA public (the exact
#     statement Prisma's reset/shadow-reset runs). On disposable databases
#     the migrator owns the database so Prisma may reset it freely.
#   * The migrator has BYPASSRLS so data backfills inside migrations are not
#     silently filtered by FORCE ROW LEVEL SECURITY (migrations previously
#     ran as the superuser, which bypasses RLS implicitly).
#   * app_user is NOSUPERUSER NOBYPASSRLS — tenant isolation applies to it.
#   * hc_safety.database_identity records the environment classification and
#     a random instance_id; hc_safety.cluster_system_identifier() exposes the
#     cluster's pg_control system identifier. Both are owned by the
#     superuser, so neither the migrator nor app_user can alter them, and a
#     Prisma reset (which only touches schema public) cannot remove them.
#     The db-safety wrapper refuses any target whose identity it cannot read.
set -euo pipefail

: "${HC_DB_NAME:?HC_DB_NAME is required}"
: "${HC_ENVIRONMENT:?HC_ENVIRONMENT is required}"
: "${HC_MIGRATOR_ROLE:?HC_MIGRATOR_ROLE is required}"
: "${HC_MIGRATOR_PASSWORD:?HC_MIGRATOR_PASSWORD is required}"
: "${HC_APP_USER_PASSWORD:?HC_APP_USER_PASSWORD is required}"

case "$HC_ENVIRONMENT" in
  development) DISPOSABLE=off ;;
  disposable-shadow|disposable-test) DISPOSABLE=on ;;
  *) echo "001-hc-roles-and-database.sh: unknown HC_ENVIRONMENT '$HC_ENVIRONMENT' — refusing (fail closed)" >&2; exit 1 ;;
esac

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v db="$HC_DB_NAME" -v env="$HC_ENVIRONMENT" -v disposable="$DISPOSABLE" \
  -v migrator="$HC_MIGRATOR_ROLE" -v migrator_pw="$HC_MIGRATOR_PASSWORD" \
  -v app_pw="$HC_APP_USER_PASSWORD" -v su="$POSTGRES_USER" <<'EOSQL'
CREATE ROLE :"migrator" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS PASSWORD :'migrator_pw';
CREATE ROLE app_user LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'app_pw';

\if :disposable
CREATE DATABASE :"db" OWNER :"migrator";
\else
CREATE DATABASE :"db" OWNER :"su";
\endif
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE :"db" TO :"migrator", app_user;

-- Nothing else on this cluster is for application use.
REVOKE CONNECT ON DATABASE postgres FROM PUBLIC;

\connect :"db"

CREATE EXTENSION IF NOT EXISTS btree_gist;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO :"migrator";
GRANT USAGE ON SCHEMA public TO app_user;
ALTER DEFAULT PRIVILEGES FOR ROLE :"migrator" IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user;
ALTER DEFAULT PRIVILEGES FOR ROLE :"migrator" IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO app_user;

CREATE SCHEMA hc_safety AUTHORIZATION :"su";
CREATE TABLE hc_safety.database_identity (
  singleton     boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  environment   text        NOT NULL,
  database_name text        NOT NULL,
  instance_id   uuid        NOT NULL DEFAULT gen_random_uuid(),
  created_at    timestamptz NOT NULL DEFAULT now()
);
INSERT INTO hc_safety.database_identity (environment, database_name) VALUES (:'env', :'db');

CREATE FUNCTION hc_safety.cluster_system_identifier() RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
  AS $$ SELECT system_identifier::text FROM pg_control_system() $$;

REVOKE ALL ON SCHEMA hc_safety FROM PUBLIC;
REVOKE ALL ON FUNCTION hc_safety.cluster_system_identifier() FROM PUBLIC;
GRANT USAGE ON SCHEMA hc_safety TO :"migrator", app_user;
GRANT SELECT ON hc_safety.database_identity TO :"migrator", app_user;
GRANT EXECUTE ON FUNCTION hc_safety.cluster_system_identifier() TO :"migrator", app_user;

\if :disposable
\else
-- Data-layer reset guard (development databases only).
--
-- Proven on a throwaway cluster on 2026-10-13: when Prisma resets a database
-- (migrate reset, migrate dev drift-reset, db push --force-reset, or any
-- command given a --shadow-database-url) it first runs
-- DROP SCHEMA "public" CASCADE; if that fails because the role does not own
-- the schema, it falls back to DROP TABLE _prisma_migrations followed by
-- dropping every object one by one — which a migrator that owns the tables
-- CAN do. Ownership alone therefore does not stop a reset. This trigger does:
--   * dropping schema public or hc_safety, or anything inside hc_safety, or
--     the table public._prisma_migrations is always rejected (no legitimate
--     migration does these; Prisma's reset does them first);
--   * dropping more than 10 tables in a single transaction is rejected
--     unless the transaction explicitly ran SET LOCAL hc.allow_bulk_drop = 'on'
--     (the largest committed migration drops 2).
-- Event triggers also fire for superusers, so this also covers the exact
-- 2026-10-11 incident path (shadow URL = the superuser connection).
-- Raising inside sql_drop rolls the offending statement back. A superuser
-- can still ALTER EVENT TRIGGER hc_guard_destructive_drops DISABLE when a
-- deliberate, reviewed rebuild of THIS database is genuinely intended.
CREATE FUNCTION hc_safety.guard_destructive_drops() RETURNS event_trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  obj record;
  n_tables int := 0;
  total int;
BEGIN
  FOR obj IN SELECT * FROM pg_event_trigger_dropped_objects() LOOP
    IF obj.object_type = 'schema' AND obj.object_name IN ('public', 'hc_safety') THEN
      RAISE EXCEPTION 'hc_safety: refusing to drop schema "%" on a protected development database (Prisma reset / shadow-reset signature)', obj.object_name
        USING HINT = 'Use the db-safety wrapper (npm run db:*) and a disposable shadow/test database instead.';
    END IF;
    IF obj.schema_name = 'hc_safety' THEN
      RAISE EXCEPTION 'hc_safety: refusing to drop % % on a protected development database', obj.object_type, obj.object_identity;
    END IF;
    IF obj.object_type = 'table' AND obj.schema_name = 'public' AND obj.object_name = '_prisma_migrations' THEN
      RAISE EXCEPTION 'hc_safety: refusing to drop public._prisma_migrations on a protected development database (Prisma reset signature)'
        USING HINT = 'Use the db-safety wrapper (npm run db:*) and a disposable shadow/test database instead.';
    END IF;
    IF obj.object_type = 'table' THEN
      n_tables := n_tables + 1;
    END IF;
  END LOOP;
  total := coalesce(nullif(current_setting('hc.tables_dropped_in_tx', true), ''), '0')::int + n_tables;
  PERFORM set_config('hc.tables_dropped_in_tx', total::text, true);
  IF total > 10 AND coalesce(current_setting('hc.allow_bulk_drop', true), '') <> 'on' THEN
    RAISE EXCEPTION 'hc_safety: refusing to drop % tables in one transaction on a protected development database', total
      USING HINT = 'If this is a reviewed migration, it must SET LOCAL hc.allow_bulk_drop = ''on'' explicitly.';
  END IF;
END
$$;
REVOKE ALL ON FUNCTION hc_safety.guard_destructive_drops() FROM PUBLIC;
CREATE EVENT TRIGGER hc_guard_destructive_drops ON sql_drop
  EXECUTE FUNCTION hc_safety.guard_destructive_drops();
\endif
EOSQL

echo "001-hc-roles-and-database.sh: initialized '$HC_DB_NAME' as '$HC_ENVIRONMENT' (disposable=$DISPOSABLE)"
