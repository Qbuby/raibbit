// 第 3 轮补丁 d（幂等）：去重只管「数据」：时间窗口（68 周 / 1 年后）和分数（2/3）不算重复、不剥；剥数字后收拾残局；说明去掉开头的「是 / 为」
import { readFileSync, writeFileSync } from "node:fs";

const F = "D:/program/raibbit/src/shell-anim.js";
const raw = readFileSync(F, "utf8");
const crlf = (raw.match(/\r\n/g) || []).length * 2 > (raw.match(/\n/g) || []).length;
let s = raw.replace(/\r\n/g, "\n");
const log = [];
function rep(label, from, to) {
  const c = s.split(from).length - 1;
  if (c === 0) { log.push((s.includes(to) ? "skip " : "MISS ") + label); return; }
  if (c > 1) { log.push("AMBIG " + label + " x" + c); return; }
  s = s.replace(from, () => to);
  log.push("ok   " + label);
}
const BLOCK = String.raw`/** 去重只管「数据」：时间窗口（68 周、1 年后、3 个月）和分数（2/3）是背景信息，跨页出现不算重复，也不剥 */
function dedupable(text, h) {
  const s = String(text == null ? "" : text);
  const at = Math.max(0, (h && h.index) || 0);
  const m = s.slice(at).match(/^-?\d+(?:\.\d+)?/);
  const end = at + (m ? m[0].length : 0);
  if (/[/／]\s*$/.test(s.slice(0, at)) || /^\s*[/／]\s*\d/.test(s.slice(end))) return false;
  if (/^\s*(?:周|个月|月|年|天|日|小时|分钟|秒)/.test(s.slice(end))) return false;
  return true;
}
/** 剥数字后收拾残局：汉字间多余的空格并掉、连着的符号只留最后一个、两头挂着的 + / 、 去掉（「需饮食运动+」→「需饮食运动」，「反弹 / +胃肠反应」→「反弹+胃肠反应」） */
function stripNums(text, keys) {
  const src = String(text == null ? "" : text);
  const out = String(stripNums0(src, keys));
  if (out === src) return out;
  return out
    .replace(/([\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, "$1")
    .replace(/(?:\s*[+＋/／&、，,]\s*){2,}/g, (m) => m.trim().slice(-1))
    .replace(/^[\s+＋/／&、，,]+|[\s+＋/／&、，,]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}
`;
if (s.includes("function stripNums0(")) log.push("skip wrap");
else rep("wrap-stripNums", "function stripNums(text, keys) {", BLOCK.split("\n").map((l, i) => (i === 0 || !l ? l : "  " + l)).join("\n") + "  function stripNums0(text, keys) {");
rep("dedupe-filter", "for (const h of numHits(p.props[k])) {", "for (const h of numHits(p.props[k]).filter((x) => dedupable(p.props[k], x))) {");
rep("caption-lead", String.raw`const t = String(text == null ? "" : text).replace(/\s+/g, " ").trim().replace(/^[，,、：:；;。\s]+|[，,、：:；;。\s]+$/g, "");`, String.raw`const t = String(text == null ? "" : text).replace(/\s+/g, " ").trim().replace(/^[，,、：:；;。\s]+|[，,、：:；;。\s]+$/g, "").replace(/^(?:而且|并且|是|为|的|了)+/, "");`);
rep("test-exports", "dedupeNumbers, readSlide }", "dedupeNumbers, readSlide, stripNums, dedupable, captionFor }");
const out = crlf ? s.replace(/\n/g, "\r\n") : s;
if (out !== raw) writeFileSync(F, out, "utf8");

const E = "D:/program/raibbit/tools/e2e-r3.mjs";
let e = readFileSync(E, "utf8");
if (!e.includes("warnTexts")) {
  e = e.replace("let warns = 0;", "let warns = 0;\nconst warnTexts = [];")
    .replace(`else if (m.type() === "error" || m.type() === "warning") warns++;`, `else if (m.type() === "error" || m.type() === "warning") { warns++; if (warnTexts.length < 3) warnTexts.push(m.type() + ": " + t.slice(0, 200)); }`)
    .replace(`"warns=" + warns);`, `"warns=" + warns, JSON.stringify(warnTexts));`);
  writeFileSync(E, e, "utf8");
  log.push("ok   e2e warn capture");
} else log.push("skip e2e warn capture");
console.log(log.join("\n"));
