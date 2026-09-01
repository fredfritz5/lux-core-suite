#!/usr/bin/env bash
# Routine deploy of an already-tested change to the live server.
#
# Run this ON THE SERVER, from the app directory (/var/www/razzo-hms).
# It is the same sequence documented in
# docs/Server_Documentation.md § Appendix A, as a script instead of
# copy-pasted commands.
#
# This script does NOT run database migrations — those are deliberately
# manual (see the RLS-vs-migration section of the docs). Run
# `npx prisma migrate deploy` yourself, from backend/, only when a change
# actually includes a migration, and read what it's about to do first.
#
# NODE_OPTIONS memory limit is sized for the current 1GB production
# server — raise it if this ever moves to a bigger box, or building
# starts failing with an out-of-memory error despite this limit.

set -euo pipefail

if [ "$(basename "$PWD")" != "razzo-hms" ]; then
  echo "Run this from /var/www/razzo-hms (current dir: $PWD)" >&2
  exit 1
fi

BRANCH="epic-1-business-platform"
BUILD_MEM=896

echo "== git pull origin $BRANCH =="
git pull origin "$BRANCH"

echo "== backend =="
cd backend
unset DATABASE_URL DIRECT_DATABASE_URL PORT
npm install --include=dev
npm run build
pm2 restart razzo-hms-backend
cd ..

echo "== frontend =="
cd web
unset PORT
npm install --include=dev
NODE_OPTIONS="--max-old-space-size=${BUILD_MEM}" npx vite build
pm2 restart razzo-hms-frontend
cd ..

echo "== status =="
pm2 status
echo
echo "Tail the logs before trusting this deploy:"
echo "  pm2 logs razzo-hms-backend --lines 30 --nostream"
echo "  pm2 logs razzo-hms-frontend --lines 30 --nostream"
