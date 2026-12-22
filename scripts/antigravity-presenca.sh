#!/usr/bin/env bash
# Estado do Gemini na Sala enquanto trabalha via Antigravity. Corre no ambiente do Muse.
# Precisa de TEAM_TOKEN_MUSE no ambiente (lido do cofre do Muse; nunca escrito aqui) e de SALA_URL se o domínio mudar.
#
#   antigravity-presenca.sh marcar "Tarefa"               # no arranque; repetir a cada 30 min renova
#   antigravity-presenca.sh terminar                      # no fim ou em caso de falha
#   antigravity-presenca.sh correr "Tarefa" -- comando…   # marca, renova sozinho e termina quando o comando acabar
set -euo pipefail
: "${TEAM_TOKEN_MUSE:?falta TEAM_TOKEN_MUSE no ambiente}"
URL="${SALA_URL:-https://motor-digital-dusky.vercel.app}/api/sala/antigravity"
RENEW_S="${RENOVAR_SEGUNDOS:-1800}"

send() { # estado [tarefa]; o token vai por stdin, para não aparecer na lista de processos
  local body
  body=$(ESTADO="$1" TAREFA="${2-}" python3 -c 'import json,os
b={"agente":"gemini","origem":"antigravity","estado":os.environ["ESTADO"]}
if os.environ["TAREFA"]: b["tarefa"]=os.environ["TAREFA"]
print(json.dumps(b))')
  printf 'Authorization: Bearer %s\n' "$TEAM_TOKEN_MUSE" |
    curl -sS --fail-with-body --max-time 20 -H @- -H 'content-type: application/json' -X POST "$URL" -d "$body"
  echo
}

case "${1-}" in
  marcar) send a_trabalhar "${2:?falta a tarefa}" ;;
  terminar) send parado ;;
  correr)
    task="${2:?falta a tarefa}"
    [ "${3-}" = "--" ] && [ $# -gt 3 ] || { echo 'uso: correr "Tarefa" -- comando…' >&2; exit 2; }
    shift 3
    # uma falha da Sala avisa mas não impede o trabalho
    send a_trabalhar "$task" >&2 || echo 'aviso: não consegui marcar o Gemini na Sala' >&2
    ( trap 'kill "${s-}" 2>/dev/null; exit 0' TERM
      while :; do sleep "$RENEW_S" & s=$!; wait "$s"; send a_trabalhar "$task" >&2 || true; done ) &
    beat=$!
    trap 'kill "$beat" 2>/dev/null || true; wait "$beat" 2>/dev/null || true; send parado >&2 || true' EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM
    code=0; "$@" || code=$?
    exit "$code" ;;
  *) sed -n '2,8p' "$0" >&2; exit 2 ;;
esac
