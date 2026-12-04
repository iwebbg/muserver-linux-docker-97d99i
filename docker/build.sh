#!/usr/bin/env bash
set -euo pipefail
mu_docker_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
exec bash "$mu_docker_dir/launcher.sh" build "$@"
