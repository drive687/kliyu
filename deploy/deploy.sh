#!/bin/bash
# 一键发布：先推 dev，再让测试环境拉取；prod 才合并 main、动正式环境。
# 用法：bash deploy/deploy.sh staging     # 默认；只动测试环境
#       bash deploy/deploy.sh prod        # 合并 dev→main，动正式环境
set -euo pipefail
cd "$(dirname "$0")/.."
ENV="${1:-staging}"
STAGING_URL="https://43.103.0.49"

if [ -n "$(git status --porcelain)" ]; then
  echo "还有未提交的改动，先 commit："
  git status --short
  exit 1
fi

if [ "$ENV" = "staging" ]; then
  BRANCH="$(git branch --show-current)"
  if [ "$BRANCH" != "dev" ]; then
    echo "staging 只能从 dev 发布，当前是 $BRANCH。"
    exit 1
  fi
  git push origin dev
  echo "→ 测试环境拉 dev 并重启"
  ssh -o ConnectTimeout=15 wuxian "set -e; cd /opt/kliyu-staging && git pull --ff-only -q && systemctl restart kliyu-staging.service && sleep 1 && KY_HEALTH_SITE=$STAGING_URL KY_HEALTH_SERVICE=kliyu-staging.service KY_HEALTH_CERT_MIN_DAYS=3 /usr/bin/python3 /opt/kliyu-staging/health_check.py --json"
  echo "→ 测试环境公网检查"
  curl -sS -m 20 "$STAGING_URL/api/health" | python3 -c 'import json,sys; d=json.load(sys.stdin); print("staging:", d["build"], "upstream", d["upstream_configured"])'
elif [ "$ENV" = "prod" ]; then
  git checkout main
  git merge --ff-only dev
  git push origin main
  git checkout dev
  echo "→ 正式环境拉 main 并重启"
  ssh -o ConnectTimeout=15 wuxian 'set -e; cd /opt/kliyu && git pull --ff-only -q && systemctl restart kliyu.service && sleep 1 && /usr/bin/python3 /opt/kliyu/health_check.py --json'
  echo "→ 正式环境公网检查"
  curl -sS -m 20 https://kliyu.cn/api/health | python3 -c 'import json,sys; d=json.load(sys.stdin); print("live:", d["build"], "upstream", d["upstream_configured"])'
else
  echo "未知环境：$ENV（用 staging 或 prod）"
  exit 1
fi
