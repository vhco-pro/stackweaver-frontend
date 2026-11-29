#!/bin/sh
# Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.
#
# Gives Zitadel its database connection as one connection string (Database.Postgres.DSN) with
# every value quoted, and creates Zitadel's database when it does not exist yet. Zitadel joins its
# separate Host, User and Password settings into a connection string without quoting them, so a
# password holding a space, a quote or a backslash would not reach PostgreSQL unchanged. Values are
# quoted the way the API quotes its own (quoteDSNValue in core/repository/database.go).
#
# Runs in the postgres image, which has pg_isready and psql. It reads the libpq variables PGHOST,
# PGPORT, PGUSER, PGPASSWORD and PGSSLMODE (psql reads them itself, so the password is never put on
# a command line or in a query), and:
#   ZITADEL_DATABASE   Zitadel's database name (default zitadel)
#   ZITADEL_DB_CONFIG  the Zitadel configuration file to write (default /zitadel-db/database.yaml)
#
# The Helm chart and the Docker Compose example ship this same file.
set -eu

: "${PGHOST:?PGHOST is required}"
: "${PGUSER:?PGUSER is required}"
: "${PGPASSWORD:?PGPASSWORD is required}"
export PGPORT="${PGPORT:-5432}"
export PGSSLMODE="${PGSSLMODE:-disable}"
database="${ZITADEL_DATABASE:-zitadel}"
config="${ZITADEL_DB_CONFIG:-/zitadel-db/database.yaml}"

for name in PGHOST PGPORT PGUSER PGPASSWORD PGSSLMODE ZITADEL_DATABASE; do
  eval "value=\${$name:-}"
  case "$value" in
    *[[:cntrl:]]*)
      echo "$name contains a control character, which a Zitadel configuration value cannot hold" >&2
      exit 1 ;;
  esac
done

# escape CHARS VALUE prints VALUE with a backslash before every character listed in CHARS.
escape() {
  rest="$2" out=""
  while [ -n "$rest" ]; do
    tail="${rest#?}"
    char="${rest%"$tail"}"
    rest="$tail"
    case "$1" in *"$char"*) out="$out\\$char" ;; *) out="$out$char" ;; esac
  done
  printf '%s' "$out"
}

# quote VALUE prints VALUE as a quoted connection string value: in single quotes, with backslash
# and single quote escaped.
quote() {
  printf "'%s'" "$(escape "\\'" "$1")"
}

until pg_isready -q -d postgres; do
  echo "Waiting for PostgreSQL at $PGHOST:$PGPORT..."
  sleep 2
done

# Zitadel creates its database itself only from the separate settings; with a connection string it
# expects the database to exist. The connecting user needs CREATEDB for a new installation, as it
# did when Zitadel created the database.
psql -X -q -v ON_ERROR_STOP=1 -v database="$database" -d postgres <<'SQL'
SELECT format('CREATE DATABASE %I', :'database')
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'database')\gexec
SQL

dsn="host=$(quote "$PGHOST") port=$(quote "$PGPORT") user=$(quote "$PGUSER") password=$(quote "$PGPASSWORD") dbname=$(quote "$database") sslmode=$(quote "$PGSSLMODE")"

umask 077
printf 'Database:\n  Postgres:\n    DSN: "%s"\n' "$(escape '\"' "$dsn")" >"$config.tmp"
mv "$config.tmp" "$config"
echo "Wrote Zitadel's database connection to $config"
