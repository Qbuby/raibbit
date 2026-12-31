// 第 4 轮补丁 a（幂等，可重复跑）：渲染前跨页数字去重改保守（src/shell-anim.js），并改 tools/test-r3.mjs 里依赖旧行为的断言
// 归属：固定页 → 数字写在面板等标量栏里的页（对照页）→ 数据卡里有它的页 → 第一个出现它的页；不再把数字搬进别页的数据卡
// 标量栏：剥完读得通才剥（≥3 个汉字或拉丁词、不残缺、不和另一栏撞成一样、不让对照只剩一边有数），否则原样保留；不再拿正文短句顶替、不填「要点」
// 列表：只删「行里能去重的数字都在别页留着」的行，不删空；删不了的剥得通才剥，否则原样保留；不再换模板
// 剥数字时跳过时间窗口和分数（2/3）里的数。新代码在 tools/r4a-*.block.js；改完要 node build.mjs 重建 dist/ai-pipeline.html
import { readFileSync, writeFileSync } from "node:fs";

const ROOT = "D:/program/raibbit/";
const log = [];
const blk = (name) => readFileSync(ROOT + "tools/" + name, "utf8").replace(/\r\n/g, "\n").replace(/\n$/, "");
function load(rel) {
  const file = ROOT + rel;
  const raw = readFileSync(file, "utf8");
  const crlf = (raw.match(/\r\n/g) || []).length * 2 > (raw.match(/\n/g) || []).length;
  return { rel, file, raw, crlf, s: raw.replace(/\r\n/g, "\n") };
}
function save(f) {
  const out = f.crlf ? f.s.replace(/\n/g, "\r\n") : f.s;
  if (out !== f.raw) writeFileSync(f.file, out, "utf8");
  log.push("saved " + f.rel + " changed=" + (out !== f.raw) + " crlf=" + f.crlf);
}
function exact(f, label, from, to) {
  const c = f.s.split(from).length - 1;
  if (c === 1) { f.s = f.s.replace(from, () => to); log.push("ok    " + label); return; }
  log.push((c === 0 ? (f.s.includes(to) ? "skip  " : "MISS  ") : "AMBIG ") + label + (c > 1 ? " x" + c : ""));
}
function between(f, label, startMarker, endMarker, blockName, done) {
  if (f.s.includes(done)) { log.push("skip  " + label); return; }
  const a = f.s.indexOf(startMarker);
  const b = a < 0 ? -1 : f.s.indexOf(endMarker, a + startMarker.length);
  if (a < 0 || b < 0 || f.s.indexOf(startMarker, a + 1) >= 0) { log.push("MISS  " + label + " " + [a, b].join(",")); return; }
  const ls = f.s.lastIndexOf("\n", a) + 1;
  const le = f.s.lastIndexOf("\n", b) + 1;
  f.s = f.s.slice(0, ls) + blk(blockName) + "\n" + f.s.slice(le);
  log.push("ok    " + label);
}

const S = load("src/shell-anim.js");
between(S, "dropRows", "/** 列表删行：", "/** 列表删空了：", "r4a-droprows.block.js", "function partReads(");
between(S, "fixScalar", "/** 标量栏剥数字（", "/** 去掉 info 里所有数字（", "r4a-fixscalar.block.js", "const lopsided =");
between(S, "scrubPlan", "/** 非归属页：", "/** 数字在某页 props 里的上下文", "r4a-scrubplan.block.js", "function scrubPlan(p, keys, act)");
between(S, "dedupePass+dedupeNumbers", "/** 一轮去重：", "/** 自动渲染一幕：", "r4a-dedupe.block.js", "function dedupePass(list, act)");
exact(S, "stripNums0 跳过时间窗口和分数",
  "const hits = numHits(s).filter((h) => !keys || keys.has(h.key));",
  "const hits = numHits(s).filter((h) => !keys || (keys.has(h.key) && dedupable(s, h)));   // 第 4 轮：时间窗口、分数（2/3）里的同一个数不剥");
let syntaxOk = true;
try { new Function(S.s); log.push("syntax ok src/shell-anim.js"); } catch (e) { syntaxOk = false; log.push("SYNTAX " + e.message); }
if (syntaxOk) save(S);

const T = load("tools/test-r3.mjs");
for (const [label, from, to] of (await import("./r4a-test-r3.edits.mjs")).default) exact(T, "test-r3 " + label, from, to);
save(T);
console.log(log.join("\n"));
