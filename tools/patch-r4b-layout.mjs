// 第 4 轮补丁 b（幂等，可重复跑）：问题 3
// - src/shell-anim.js splitValue：分数（2/3）整体当数据卡数值，不再只取分子
// - illu-experiment.tsx：气泡跟画布缩放、贴着面板底部放在图标右边（不再盖住左栏名称）；烧杯 / 人物图标跟画布缩放
// - illu-data.tsx：数值和说明按卡片数量算可用宽度（原来固定 300，3 张卡时出框）
// 新代码在 tools/r4b-*.block.*；改完 node build.mjs 重建 dist/ai-pipeline.html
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
between(S, "splitValue 分数整体", "function splitValue(raw) {", "/** 从本页正文补数字卡：", "r4b-splitvalue.block.js", "分数（2/3、1／4）整体当数值");
try { new Function(S.s); log.push("syntax ok src/shell-anim.js"); save(S); } catch (e) { log.push("SYNTAX " + e.message); }

const E = load("server/anim/compositions/illu-experiment.tsx");
exact(E, "Flask 跟画布缩放", 'width="120" height="150" viewBox="0 0 120 150"', 'width={Math.round(120 * kitU())} height={Math.round(150 * kitU())} viewBox="0 0 120 150"');
exact(E, "Person 跟画布缩放", 'width="150" height="170" viewBox="0 0 150 170"', 'width={Math.round(150 * kitU())} height={Math.round(170 * kitU())} viewBox="0 0 150 170"');
between(E, "Bubble 缩放 + 贴底", "function Bubble({ x, y, text, color }) {", "function IlluExperiment(raw) {", "r4b-bubble.block.tsx", "bottom: Math.round(16 * u)");
exact(E, "左气泡不再从顶部挂", "<Bubble x={px(150)} y={px(30)} text={props.leftNote} color={C.teal} />", "<Bubble x={px(150)} text={props.leftNote} color={C.teal} />");
exact(E, "右气泡不再从顶部挂", "<Bubble x={px(180)} y={px(30)} text={props.rightNote} color={C.red} />", "<Bubble x={px(180)} text={props.rightNote} color={C.red} />");
// 第二步：气泡文字按面板实际宽度排（右栏不再顶出面板），坐标改传未缩放的 x0
between(E, "Bubble 按面板宽度排字", "function Bubble({ x, text, color }) {", "function IlluExperiment(raw) {", "r4b2-bubble.block.tsx", "function Bubble({ x0, text, color }) {");
exact(E, "左气泡传 x0", "<Bubble x={px(150)} text={props.leftNote} color={C.teal} />", "<Bubble x0={150} text={props.leftNote} color={C.teal} />");
exact(E, "右气泡传 x0", "<Bubble x={px(180)} text={props.rightNote} color={C.red} />", "<Bubble x0={180} text={props.rightNote} color={C.red} />");
save(E);

const D = load("server/anim/compositions/illu-data.tsx");
exact(D, "按卡片数量算宽度 + DataCard 收 fitW", "function DataCard({ line, i, px }) {", blk("r4b-fitw.block.tsx"));
exact(D, "数值按 fitW 排", "const v = kitFit(value, 300, 1, 92, 56);", "const v = kitFit(value, fitW, 1, 92, 56);");
exact(D, "说明按 fitW 排", "const d = kitFit(desc, 300, 2, 44, 40);", "const d = kitFit(desc, fitW, 2, 44, 40);");
exact(D, "fitW 传给卡片", "<DataCard key={i} line={ln} i={i} px={px} />", "<DataCard key={i} line={ln} i={i} px={px} fitW={cardFitW(cards.length)} />");
save(D);
console.log(log.join("\n"));
