#!/usr/bin/env bash
# Shared launcher; dotenv is passed to Compose and never executed as shell code.
set -euo pipefail
mu_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
mu_action="${1:-}"
shift
case "$mu_action" in up|down|build) ;; *) exit 2 ;; esac
if [[ "${1:-}" == --help || "${1:-}" == -h ]]; then
    printf 'Usage: ./docker/%s.sh [all|service] [Compose options...]\n' "$mu_action"
    printf '%s\n' 'Без target: интерактивен избор. Enter избира all; EOF отменя.' \
        'Всички команди ползват compose.yaml, root .env и game профила.' \
        'up: -d --build; --no-build използва готовите образи.' \
        'down: спира целия проект; volumes се запазват по подразбиране.'
    exit 0
fi
mu_targets=(all)
if [[ "$mu_action" != down ]]; then
    mu_targets+=(connect-server auth-server data-server game-server database-migrate)
    if [[ "$mu_action" == up ]]; then mu_targets+=(postgres dozzle); fi
fi
mu_target=""
if [[ $# -gt 0 && "$1" != -* ]]; then
    mu_target="$1"
    shift
else
    printf '\nMU server — %s\n' "$mu_action" >&2
    for mu_index in "${!mu_targets[@]}"; do
        printf '[%s] %s\n' "$((mu_index+1))" "${mu_targets[$mu_index]}" >&2
    done
    printf '[0] Отказ\n' >&2
    if ! read -r -p '> [1] ' mu_choice; then exit 130; fi
    mu_choice="${mu_choice:-1}"
    case "$mu_choice" in
        0) exit 130 ;;
        [1-9])
            if ((mu_choice > ${#mu_targets[@]})); then printf 'Невалиден избор.\n' >&2; exit 2; fi
            mu_target="${mu_targets[$((mu_choice-1))]}" ;;
        *) printf 'Невалиден избор.\n' >&2; exit 2 ;;
    esac
fi
mu_valid=false
for mu_allowed in "${mu_targets[@]}"; do
    if [[ "$mu_target" == "$mu_allowed" ]]; then mu_valid=true; break; fi
done
if [[ "$mu_valid" != true ]]; then printf 'Неподдържан target: %s\n' "$mu_target" >&2; exit 2; fi
if [[ ! -f "$mu_root/.env" ]]; then
    printf '%s\n' 'Липсва .env в проекта. Копирай .env.example в .env и попълни:' \
        'POSTGRES_PASSWORD, AUTH_SHARED_SECRET (>=32 символа), MU_SERVER_DATA_DIR.' \
        'За локален вход: CONNECT_REALMS_FILE=./services/connectserver/config/realms.local.json' >&2
    exit 1
fi
command -v docker >/dev/null || { printf 'Docker не е намерен.\n' >&2; exit 1; }
docker compose version >/dev/null
mu_command=(docker compose --project-directory "$mu_root" --env-file "$mu_root/.env" -f "$mu_root/compose.yaml" --profile game "$mu_action")
if [[ "$mu_action" == up ]]; then
    mu_command+=(-d)
    mu_build=true
    for mu_arg in "$@"; do
        if [[ "$mu_arg" == --no-build || "$mu_arg" == --build ]]; then mu_build=false; fi
    done
    if [[ "$mu_build" == true ]]; then mu_command+=(--build); fi
fi
mu_command+=("$@")
if [[ "$mu_target" != all ]]; then mu_command+=("$mu_target"); fi
printf '\n'
printf '%q ' "${mu_command[@]}"
printf '\n'
exec "${mu_command[@]}"
