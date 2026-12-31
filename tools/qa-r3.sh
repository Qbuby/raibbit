#!/usr/bin/env bash
# 第 3 轮验收：bash tools/qa-r3.sh [最多等几秒，默认 420]
# 等线上 e2e 出 FINAL/FATAL → 按最终 4 页的素材抽 85% 处的帧，拼成 ≤11KB 的 qa/grid3.jpg → 拉日志 → 本地写摘要 tools/e2e-r3.summary.txt
cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)" || exit 1
: "${RAIBBIT_SSH_KEY:?set RAIBBIT_SSH_KEY to your SSH private key path}"
: "${RAIBBIT_DEPLOY_HOST:?set RAIBBIT_DEPLOY_HOST like ubuntu@your-server}"
KEY="$RAIBBIT_SSH_KEY"; HOST="$RAIBBIT_DEPLOY_HOST"; Q="${RAIBBIT_QA_DIR:-$HOME/.zcode/qa}"; mkdir -p "$Q"
WAIT="${1:-420}"
timeout $((WAIT + 120)) ssh -i "$KEY" -o ConnectTimeout=8 "$HOST" "WAIT=$WAIT bash -s" > tools/e2e-r3.qa.txt 2>&1 <<'EOF'
cd ~/raibbit
end=$(( $(date +%s) + WAIT ))
until grep -q 'FINAL\|FATAL' e2e-r3.log 2>/dev/null || [ "$(date +%s)" -ge "$end" ]; do sleep 8; done
if ! grep -q 'FINAL\|FATAL' e2e-r3.log 2>/dev/null; then echo "E2E_NOT_DONE"; grep STATE e2e-r3.log | tail -1 | cut -c1-300; exit 3; fi
names=$(node -e 'const l=require("fs").readFileSync("e2e-r3.log","utf8").split("\n").find(x=>x.includes(" TEMPLATES "));try{for(const s of JSON.parse(l.slice(l.indexOf(" TEMPLATES ")+11)))console.log((s&&s.src)||"-")}catch(e){}' 2>/dev/null)
files=""
for nm in $names; do f=$(find server/data/assets -newer /tmp/e2e3.start -name "$nm" 2>/dev/null | head -1); [ -n "$f" ] && files="$files $f"; done
[ "$(echo $files | wc -w)" -ge 4 ] || files=$(ls -t $(find server/data/assets -newer /tmp/e2e3.start -name '*.webm') | head -4 | tac)
mkdir -p /tmp/qa3 && rm -f /tmp/qa3/*
i=0
for f in $files; do
  i=$((i+1))
  n=$(ffprobe -v error -count_frames -select_streams v:0 -show_entries stream=nb_read_frames -of csv=p=0 "$f")
  k=$(( n * 85 / 100 ))
  ffmpeg -v error -y -i "$f" -vf "select=eq(n\,$k),scale=540:-1" -frames:v 1 /tmp/qa3/p$i.png
done
echo "frames=$i"
if [ "$i" -ge 4 ]; then
  ffmpeg -v error -y -i /tmp/qa3/p1.png -i /tmp/qa3/p2.png -i /tmp/qa3/p3.png -i /tmp/qa3/p4.png -filter_complex "xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0" /tmp/qa3/grid.png
  for w in 560 480 420 360; do for q in 10 14 18 22 27 31; do
    ffmpeg -v error -y -i /tmp/qa3/grid.png -vf "scale=$w:-1" -q:v $q /tmp/qa3/grid.jpg
    s=$(stat -c%s /tmp/qa3/grid.jpg); [ "$s" -le 11000 ] && break 2
  done; done
  echo "grid.jpg w=$w q=$q bytes=$s"
fi
EOF
rc=$?
iconv -c -f UTF-8 -t GBK tools/e2e-r3.qa.txt
[ "$rc" = 0 ] || { echo "QA_RC=$rc"; exit "$rc"; }
scp -q -i "$KEY" -o ConnectTimeout=10 "$HOST:~/raibbit/e2e-r3.log" tools/e2e-r3.log || echo "NO_LOG"
scp -q -i "$KEY" -o ConnectTimeout=10 "$HOST:/tmp/qa3/grid.jpg" "$Q/grid3.jpg" 2>/dev/null || echo "NO_GRID"
node tools/e2e-summary.mjs tools/e2e-r3.log tools/e2e-r3.summary.txt
