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
# PGPORT, PGUSER, PGPASSWORD, PGSSLMODE, PGSSLROOTCERT, PGSSLCERT and PGSSLKEY (psql reads them
# itself, so the password is never put on a command line or in a query), and:
#   ZITADEL_DATABASE   Zitadel's database name (default zitadel)
#   ZITADEL_DB_CONFIG  the Zitadel configuration file to write (default /zitadel-db/database.yaml)
#   ZITADEL_DB_WAIT    seconds to wait for PostgreSQL and for the setup query; unset waits as long
#                      as PostgreSQL takes to start
#   CUSTOM_CA_FILE     the custom CA the chart mounts (default /etc/ssl/certs/custom-ca.crt)
#
# The connection string carries no password: Zitadel's driver reads PGPASSWORD from its own
# environment, so an error that prints the connection string cannot print the password. It carries
# sslrootcert, sslcert and sslkey when the matching variable is set.
#
# The Helm chart and the Docker Compose example ship this same file.
set -eu

: "${PGHOST:?PGHOST is required}"
: "${PGUSER:?PGUSER is required}"
: "${PGPASSWORD:?PGPASSWORD is required}"
export PGPORT="${PGPORT:-5432}"
export PGSSLMODE="${PGSSLMODE:-disable}"
export PGCONNECT_TIMEOUT="${PGCONNECT_TIMEOUT:-10}"
database="${ZITADEL_DATABASE:-zitadel}"
config="${ZITADEL_DB_CONFIG:-/zitadel-db/database.yaml}"
wait="${ZITADEL_DB_WAIT:-}"
custom_ca="${CUSTOM_CA_FILE:-/etc/ssl/certs/custom-ca.crt}"

case "$wait" in
  ''|*[!0-9]*) [ -z "$wait" ] || { echo "ZITADEL_DB_WAIT must be a number of seconds" >&2; exit 1; } ;;
esac

for name in PGHOST PGPORT PGUSER PGPASSWORD PGSSLMODE PGSSLROOTCERT PGSSLCERT PGSSLKEY ZITADEL_DATABASE; do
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

# The DSN keeps sslrootcert=system, which Zitadel resolves against its own image's roots plus
# customCA. This image has no roots of its own, so psql and pg_isready trust a bundle written from
# customCA instead.
dsn_root="${PGSSLROOTCERT:-}"
if [ "$dsn_root" = "system" ]; then
  if [ ! -s "$custom_ca" ]; then
    echo "PGSSLROOTCERT is system but no customCA is mounted: this image has no CA roots of its own, so set customCA (or a postgresql.external.rootCertSecret) to the CA that signed the PostgreSQL server certificate" >&2
    exit 1
  fi
  bundle="$(dirname "$config")/zitadel-ca-bundle.crt"
  cp "$custom_ca" "$bundle"
  export PGSSLROOTCERT="$bundle"
fi

started=$(date +%s)
until pg_isready -q -d postgres; do
  if [ -n "$wait" ] && [ $(( $(date +%s) - started )) -ge "$wait" ]; then
    echo "PostgreSQL at $PGHOST:$PGPORT is not ready after ${wait}s; trying the setup anyway"
    break
  fi
  echo "Waiting for PostgreSQL at $PGHOST:$PGPORT..."
  sleep 2
done

# Zitadel creates its database itself only from the separate settings; with a connection string it
# expects the database to exist. The connecting user needs CREATEDB for a new installation, as it
# did when Zitadel created the database. A connection that fails here exits with libpq's own error,
# such as a certificate that does not verify.
sql="SELECT format('CREATE DATABASE %I', :'database')
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'database')\\gexec"
status=0
if [ -n "$wait" ]; then
  printf '%s\n' "$sql" | timeout "$wait" psql -X -q -v ON_ERROR_STOP=1 -v database="$database" -d postgres || status=$?
  if [ "$status" -eq 124 ]; then
    echo "database setup timed out after ${wait}s" >&2
    exit 1
  fi
else
  printf '%s\n' "$sql" | psql -X -q -v ON_ERROR_STOP=1 -v database="$database" -d postgres || status=$?
fi
[ "$status" -eq 0 ] || exit "$status"

dsn="host=$(quote "$PGHOST") port=$(quote "$PGPORT") user=$(quote "$PGUSER") dbname=$(quote "$database") sslmode=$(quote "$PGSSLMODE")"
[ -n "$dsn_root" ] && dsn="$dsn sslrootcert=$(quote "$dsn_root")"
[ -n "${PGSSLCERT:-}" ] && dsn="$dsn sslcert=$(quote "$PGSSLCERT")"
[ -n "${PGSSLKEY:-}" ] && dsn="$dsn sslkey=$(quote "$PGSSLKEY")"

umask 077
printf 'Database:\n  Postgres:\n    DSN: "%s"\n' "$(escape '\"' "$dsn")" >"$config.tmp"
mv "$config.tmp" "$config"
echo "Wrote Zitadel's database connection to $config"
