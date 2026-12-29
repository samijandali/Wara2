#!/usr/bin/env bash
# Deploy Wara2: git pull, compose up --build, wait for the health check, prune BuildKit cache.
#
# Usage (from the folder for that environment):
#   ./deploy.sh uat    # docker-compose.uat.yml → port 3100
#   ./deploy.sh main   # docker-compose.main.yml → port 3101
#
# Env (or put them in .env next to this script, see .env.example):
#   APP_PASSWORD                Required. The password everyone signs in with
#   SEED_PLAYERS                Optional, first start only: "Sami,David,Elie"
#   DOCKER_BUILDER_PRUNE_UNTIL  Keep BuildKit cache newer than this (default: 168h)

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

usage() {
  echo "Usage: $0 <uat|main>" >&2
  exit 1
}

TARGET="${1:-}"
case "$TARGET" in
  uat)
    COMPOSE_FILE="docker-compose.uat.yml"
    PORT=3100
    ;;
  main)
    COMPOSE_FILE="docker-compose.main.yml"
    PORT=3101
    ;;
  *)
    usage
    ;;
esac

if [[ ! -f "$COMPOSE_FILE" ]]; then
  echo "error: $COMPOSE_FILE not found in $ROOT" >&2
  exit 1
fi

if [[ -z "${APP_PASSWORD:-}" ]] && ! grep -Eq '^APP_PASSWORD=.+' .env 2>/dev/null; then
  echo "error: set APP_PASSWORD in $ROOT/.env first (cp .env.example .env)" >&2
  exit 1
fi

echo "==> git pull"
git pull

echo "==> docker compose -f $COMPOSE_FILE up -d --build"
docker compose -f "$COMPOSE_FILE" up -d --build

echo "==> waiting for http://localhost:$PORT/api/health"
for i in $(seq 1 30); do
  if curl -fsS "http://localhost:$PORT/api/health" >/dev/null 2>&1; then
    echo "    healthy after ${i}s"
    break
  fi
  if [[ "$i" == 30 ]]; then
    echo "error: no healthy response after 30s. Recent logs:" >&2
    docker compose -f "$COMPOSE_FILE" logs --tail=50 web >&2 || true
    exit 1
  fi
  sleep 1
done

echo "==> docker builder prune (until=${DOCKER_BUILDER_PRUNE_UNTIL:-168h})"
docker builder prune -f --filter "until=${DOCKER_BUILDER_PRUNE_UNTIL:-168h}" || true

echo "==> done: $TARGET at http://localhost:$PORT"
