#!/usr/bin/env bash
# 本地启动原型。KY_ZL_KEY 没设时，从无限服务器的 app.env 里读（不落盘）。
set -euo pipefail
cd "$(dirname "$0")"

if [ -z "${KY_ZL_KEY:-}" ]; then
  if ssh -o ConnectTimeout=6 -o BatchMode=yes wuxian-cn true 2>/dev/null; then
    KY_ZL_KEY="$(ssh -o ConnectTimeout=10 wuxian-cn \
      "grep '^ZL_KEY=' /opt/new-api/app.env | cut -d= -f2-")"
    export KY_ZL_KEY
  else
    echo "KY_ZL_KEY 未设置。请先 export KY_ZL_KEY=...（无限的上游 key）。" >&2
    exit 1
  fi
fi

exec python3 app.py
