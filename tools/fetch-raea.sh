#!/usr/bin/env bash
# 分段并行下载 raea Windows 包（单连接被限速到 ~44KB/s，Range 可用所以并发拉）
# 用法：bash tools/fetch-raea.sh [并发数]
set -u

URL="https://github.com/shinyobjectz/raea/releases/download/v0.1.17/raea-0.1.17-windows-x86_64.zip"
EXPECT="0837dc99b672dc54c86f90a99e4bded3569de7c022850fdfa89d9a10e6c3e594"
TOTAL=360362310
OUT_DIR="/tmp/raea-dl"
N="${1:-12}"

mkdir -p "$OUT_DIR/parts"
cd "$OUT_DIR" || exit 1

echo "解析最终地址…"
FINAL=$(curl -sIL -o /dev/null -w '%{url_effective}' --max-time 30 "$URL")
[ -z "$FINAL" ] && { echo "解析失败"; exit 1; }

SEG=$(( (TOTAL + N - 1) / N ))
echo "总大小 $TOTAL，$N 段，每段 $SEG"

pids=()
for i in $(seq 0 $((N - 1))); do
  start=$(( i * SEG ))
  end=$(( start + SEG - 1 ))
  [ "$end" -ge "$TOTAL" ] && end=$(( TOTAL - 1 ))
  part="parts/part_$(printf '%02d' "$i")"
  # 已下好的分片跳过（断点续传）
  have=0
  [ -f "$part" ] && have=$(stat -c %s "$part")
  need=$(( end - start + 1 ))
  if [ "$have" -ge "$need" ]; then
    echo "段 $i 已完成"
    continue
  fi
  curl -s --retry 5 --retry-delay 2 --retry-all-errors \
       -r "$(( start + have ))-$end" "$FINAL" >> "$part" &
  pids+=($!)
done

echo "并发下载中（${#pids[@]} 个连接）…"
for p in "${pids[@]}"; do wait "$p"; done

echo "合并…"
cat parts/part_* > raea.zip
SIZE=$(stat -c %s raea.zip)
echo "合并后大小 $SIZE（期望 $TOTAL）"
[ "$SIZE" != "$TOTAL" ] && { echo "❌ 大小不符"; exit 1; }

GOT=$(sha256sum raea.zip | cut -d' ' -f1)
echo "SHA-256: $GOT"
if [ "$GOT" = "$EXPECT" ]; then
  echo "✅ 校验通过"
  rm -rf parts
else
  echo "❌ 校验失败，期望 $EXPECT"
  exit 1
fi
