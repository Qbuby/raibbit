#!/usr/bin/env bash
# 第 3 轮：把修复同步到线上、重启服务、后台跑新选题 e2e。用法：bash tools/deploy-r3.sh [额外要同步的文件…]
cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)" || exit 1
: "${RAIBBIT_SSH_KEY:?set RAIBBIT_SSH_KEY to your SSH private key path}"
: "${RAIBBIT_DEPLOY_HOST:?set RAIBBIT_DEPLOY_HOST like ubuntu@your-server}"
KEY="$RAIBBIT_SSH_KEY"; HOST="$RAIBBIT_DEPLOY_HOST"
FILES="dist/ai-pipeline.html src/shell.js src/shell-anim.js server/anim/kit.mjs server/anim/compositions/illu-data.tsx server/anim/compositions/illu-flow.tsx server/anim/compositions/illu-experiment.tsx $*"
fail=0
for f in $FILES; do
  scp -q -i "$KEY" -o ConnectTimeout=10 "$f" "$HOST:~/raibbit/$f" || { echo "SCP_FAIL $f"; fail=1; }
done
scp -q -i "$KEY" -o ConnectTimeout=10 tools/e2e-r3.mjs "$HOST:~/raibbit/e2e-r3.mjs" || { echo "SCP_FAIL e2e-r3.mjs"; fail=1; }
[ "$fail" = 0 ] || exit 1
echo "synced $(echo $FILES | wc -w) files + e2e-r3.mjs"
timeout 60 ssh -i "$KEY" -o ConnectTimeout=8 "$HOST" 'bash -s' <<'EOF'
cd ~/raibbit
sudo systemctl restart raibbit; sleep 3; echo "service: $(systemctl is-active raibbit)"
touch /tmp/e2e3.start
rm -f e2e-r3.log
nohup xvfb-run -a node e2e-r3.mjs > e2e-r3.log 2>&1 &
echo "e2e started pid $!"
EOF
