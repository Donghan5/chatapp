#!/usr/bin/env bash
# Kept for existing habits; the steps live in scripts/k8s-deploy.sh.
set -euo pipefail
exec make -C "$(dirname "$0")" deploy "$@"
