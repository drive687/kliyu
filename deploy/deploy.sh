#!/bin/bash
# 一键发布：先推 main，再让香港服务器拉取并重启，最后跑体检。
# 用法：bash deploy/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -n "$(git status --porcelain)" ]; then
  echo "还有未提交的改动，先 commit："
  git status --short
  exit 1
fi

git push origin main
echo "→ 香港拉 main 并重启"
ssh -o ConnectTimeout=15 wuxian 'set -e; cd /opt/kliyu && git pull --ff-only -q && systemctl restart kliyu.service && sleep 1 && /usr/bin/python3 /opt/kliyu/health_check.py --json'
echo "→ 公网检查"
curl -sS -m 20 https://kliyu.cn/api/health | python3 -c 'import json,sys; d=json.load(sys.stdin); print("live:", d["build"], "upstream", d["upstream_configured"])'
