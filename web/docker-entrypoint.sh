#!/bin/sh
set -e

# Applies pending database migrations before the app starts, when
# RUN_MIGRATIONS_ON_START=true.
#
# Off by default: while the database is reachable from GitHub, the Docker Image
# workflow migrates it before deploying. A database on the server's private
# network can't be reached from there, so the container does it instead. If a
# migration fails the container exits, and Coolify keeps the old one running.
if [ "$RUN_MIGRATIONS_ON_START" = "true" ]; then
  echo "Applying database migrations"
  (cd /migrate && HOME=/tmp CHECKPOINT_DISABLE=1 node_modules/.bin/prisma migrate deploy)
fi

exec "$@"
