#!/usr/bin/env bash
#
# Copies the portal's database from Supabase to another Postgres and checks
# that every table arrived whole. Reads the source, never writes to it.
#
#   SOURCE_DATABASE_URL  Supabase, session pooler or direct (port 5432)
#   TARGET_DATABASE_URL  the new, empty database
#   DUMP_FILE            where to keep the copy (default ./portal.dump)
#   REPLACE_TARGET=yes   empty the target first, to run the copy again
#
# Run it with Postgres tools at least as new as both servers; see
# docs/move-off-supabase.md for the command. The dump file holds volunteers'
# personal details: keep it on the server and delete it when you're done.

set -euo pipefail
umask 077

: "${SOURCE_DATABASE_URL:?set it to the Supabase connection string, port 5432}"
: "${TARGET_DATABASE_URL:?set it to the new database connection string}"
DUMP_FILE="${DUMP_FILE:-./portal.dump}"

fail() { echo "Stopped: $*" >&2; exit 1; }
source_sql() { psql "$SOURCE_DATABASE_URL" -XAtq -v ON_ERROR_STOP=1 "$@"; }
target_sql() { psql "$TARGET_DATABASE_URL" -XAtq -v ON_ERROR_STOP=1 "$@"; }

# The transaction pooler can't hold the single session pg_dump needs.
case "$SOURCE_DATABASE_URL" in
  *:6543/*) fail "the source is the transaction pooler (6543); use port 5432" ;;
esac
# This script can empty the target, so never let that be Supabase.
case "$TARGET_DATABASE_URL" in
  *supabase.co*) fail "the target is a Supabase database; are the two swapped?" ;;
esac
[ "$SOURCE_DATABASE_URL" != "$TARGET_DATABASE_URL" ] ||
  fail "the source and target are the same database"

about="select 'Postgres ' || current_setting('server_version') || ', sorting by ' || datcollate from pg_database where datname = current_database()"
echo "Source: $(source_sql -c "$about")"
echo "Target: $(target_sql -c "$about")"
# Default timestamps are saved without a zone, in whatever the server uses.
clock="select extract(timezone from now())"
[ "$(source_sql -c "$clock")" = "$(target_sql -c "$clock")" ] ||
  fail "the two servers use different time zones; new rows would get shifted times"

existing=$(target_sql -c "select count(*) from pg_tables where schemaname = 'public'")
if [ "$existing" != 0 ]; then
  [ "${REPLACE_TARGET:-}" = yes ] ||
    fail "the target already has $existing tables; set REPLACE_TARGET=yes to empty it first"
  echo "Emptying the target ($existing tables)"
  target_sql -c "set client_min_messages = warning; drop schema public cascade; create schema public"
fi

# Dumping one schema leaves extensions out, and Supabase may keep them in a
# schema of their own that the dump refers to by name. Recreate the ones the
# portal uses exactly where they were.
trgm_schema=$(source_sql -c "select n.nspname from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_trgm'")
if [ -n "$trgm_schema" ]; then
  target_sql -v schema="$trgm_schema" <<'SQL'
set client_min_messages = warning;
create schema if not exists :"schema";
create extension if not exists pg_trgm with schema :"schema";
alter extension pg_trgm set schema :"schema";
SQL
  if [ "$trgm_schema" != public ]; then
    # Supabase puts this schema on the search path; the portal's queries and
    # future migrations may count on it.
    target_sql -v schema="$trgm_schema" <<'SQL'
select format('alter database %I set search_path = "$user", public, %I', current_database(), :'schema') \gexec
SQL
  fi
fi

echo "Copying out"
SECONDS=0
pg_dump "$SOURCE_DATABASE_URL" --format=custom --schema=public --no-owner --no-acl \
  --file="$DUMP_FILE"
echo "Copied out in ${SECONDS}s, $(du -h "$DUMP_FILE" | cut -f1)"

echo "Loading"
SECONDS=0
# The public schema already exists; everything else in the dump is wanted.
toc=$(mktemp)
trap 'rm -f "$toc"' EXIT
pg_restore --list "$DUMP_FILE" | grep -vE ' (SCHEMA|COMMENT) - (SCHEMA )?public( |$)' > "$toc"
pg_restore --dbname="$TARGET_DATABASE_URL" --use-list="$toc" --no-owner --no-acl \
  --single-transaction --exit-on-error "$DUMP_FILE"
target_sql -c "analyze"
echo "Loaded in ${SECONDS}s"

# Row counts for every table, and the number of indexes, constraints and enum
# values. If the portal was still running, busy tables may be a few rows apart.
read -r -d '' fingerprint <<'SQL' || true
select format('select %L, count(*) from public.%I', 'rows in ' || tablename, tablename)
  from pg_tables where schemaname = 'public' order by tablename \gexec
select 'indexes', count(*) from pg_indexes where schemaname = 'public';
select 'constraints', count(*) from pg_constraint c
  join pg_namespace n on n.oid = c.connamespace where n.nspname = 'public' and c.contype <> 'n';
select 'enum values', count(*) from pg_enum e join pg_type t on t.oid = e.enumtypid
  join pg_namespace n on n.oid = t.typnamespace where n.nspname = 'public';
SQL
before=$(source_sql <<<"$fingerprint")
after=$(target_sql <<<"$fingerprint")
if [ "$before" = "$after" ]; then
  echo "Everything matches:"
  echo "$after" | tr '|' ' '
else
  echo "These differ (< source, > target):"
  diff <(echo "$before") <(echo "$after") || true
  fail "the copy doesn't match the source"
fi
