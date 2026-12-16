#!/usr/bin/env bash
# Prints a replacement DOCKER_CONFIG directory when the configured credential helper is not
# installed (e.g. Docker Desktop's "desktop.exe" outside Windows), which would break even
# public image pulls. Prints nothing when Docker's own configuration works.
set -euo pipefail

config="${DOCKER_CONFIG:-$HOME/.docker}/config.json"
[ -f "$config" ] || exit 0
helper=$(sed -n 's/.*"credsStore"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$config" | head -n 1)
[ -n "$helper" ] || exit 0
command -v "docker-credential-$helper" >/dev/null 2>&1 && exit 0

replacement="$(cd "$(dirname "$0")/.." && pwd)/.cache/docker"
mkdir -p "$replacement"
[ -f "$replacement/config.json" ] || echo '{}' >"$replacement/config.json"
echo "$replacement"
