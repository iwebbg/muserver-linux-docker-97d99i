#!/usr/bin/env bash
set -euo pipefail
mu_docker_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
while true; do
    printf '\nMU Linux server\n[1] Up — стартиране\n[2] Down — спиране\n[3] Build — изграждане\n[0] Изход\n'
    if ! read -r -p '> ' mu_choice; then exit 0; fi
    case "$mu_choice" in
        0) exit 0 ;;
        1) mu_action=up ;;
        2) mu_action=down ;;
        3) mu_action=build ;;
        *) printf 'Невалиден избор.\n'; continue ;;
    esac
    if bash "$mu_docker_dir/$mu_action.sh"; then
        printf 'Готово.\n'
    else
        mu_status=$?
        printf 'Действието завърши с код %s.\n' "$mu_status"
    fi
done
