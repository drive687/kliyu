#!/usr/bin/env bash
# 本地启动原型。KY_ZL_KEY 没设时，从无限服务器的 app.env 里读（不落盘）。
set -euo pipefail
cd "$(dirname "$0")"

# 本地可选配置（不进 git）：KY_ADMIN_EMAIL / KY_ADMIN_PASSWORD 等
if [ -f .env ]; then
  set -a
  . ./.env
  set +a
fi

if [ -z "${KY_ZL_KEY:-}" ]; then
  if ssh -o ConnectTimeout=6 -o BatchMode=yes wuxian true 2>/dev/null; then
    KY_ZL_KEY="$(ssh -o ConnectTimeout=10 wuxian \
      "grep '^ZL_KEY=' /opt/kliyu/app.env | cut -d= -f2-")"
    export KY_ZL_KEY
  else
    echo "KY_ZL_KEY 未设置。请先 export KY_ZL_KEY=...（跨领域的上游 key）。" >&2
    exit 1
  fi
fi

exec python3 app.py
