// 第二轮修复（幂等，可重复跑）：
// 问题1：标题字数按视觉宽度算（半角字母/数字/空格算半字），>16 才算硬伤，15~16 只记软提示（「AI」不再被当成 2 个字、触发白跑的重写）
// 问题5：防孤字只处理末行单字（「正常进食速 / 度」）；「AUC 0.70 / 辅助」这类两字以上不动
// 同步 tools/title-formula.snippet.js，并跑标题样例自测 → tools/patch-r2.test.txt（避免 Windows 控制台中文乱码）
import { readFileSync, writeFileSync } from "node:fs";

const ROOT = "D:/program/raibbit/";
const OUT = ROOT + "tools/patch-r2.test.txt";
const log = [];

/** 与行尾无关的替换：统一成 LF 再匹配，写回时按文件里占多数的行尾还原 */
function patchFile(rel, pairs) {
  const file = ROOT + rel;
  const raw = readFileSync(file, "utf8");
  const crlf = (raw.match(/\r\n/g) || []).length * 2 > (raw.match(/\n/g) || []).length;
  let s = raw.replace(/\r\n/g, "\n");
  let changed = 0;
  for (const [label, from, to] of pairs) {
    const c = s.split(from).length - 1;
    if (c === 0 && s.includes(to)) { log.push("skip " + rel + " " + label + " (already applied)"); continue; }
    if (c !== 1) throw new Error(rel + " " + label + ": expected 1 match, got " + c);
    s = s.replace(from, () => to);
    changed++;
    log.push("ok   " + rel + " " + label);
  }
  if (changed) writeFileSync(file, crlf ? s.replace(/\n/g, "\r\n") : s, "utf8");
}

const TITLE = [
  ["P1-titleLen",
    String.raw`  const titleLen = (s) => [...String(s || "").replace(/[“”"「」]/g, "")].length;`,
    String.raw`  // 视觉宽度：半角字母/数字/空格算半个字（「AI」不再按 2 个字算）
  const titleLen = (s) => [...String(s || "").replace(/[“”"「」]/g, "")].reduce((n, ch) => n + (ch.charCodeAt(0) < 128 ? 0.5 : 1), 0);`],
  ["P1-hard16",
    String.raw`    if (segs.some((s) => titleLen(s) > 14)) hard.push("每行 ≤14 字");`,
    String.raw`    if (segs.some((s) => titleLen(s) > 16)) hard.push("每行 ≤16 字（半角字母数字算半字）");
    else if (segs.some((s) => titleLen(s) > 14)) soft.push("每行最好 ≤14 字");`]
];
patchFile("tools/title-formula.snippet.js", TITLE);
patchFile("src/shell.js", TITLE);
patchFile("server/anim/kit.mjs", [
  ["P5-orphan",
    String.raw`/** 末行孤字：只剩 ≤2 个字，或不到上一行三成半宽 */
function kitIsOrphan(lines, size) {
  if (lines.length < 2) return false;
  const last = lines[lines.length - 1];
  const prev = lines[lines.length - 2];
  return kitAtoms(last).length <= 2 || kitWidth(last, size) < kitWidth(prev, size) * 0.35;
}`,
    String.raw`/** 末行孤字：末行只剩 1 个字（标点不算），如「正常进食速 / 度」；两字及以上（「AUC 0.70 / 辅助」）不动 */
function kitIsOrphan(lines) {
  if (lines.length < 2) return false;
  return [...lines[lines.length - 1]].filter((c) => /[A-Za-z0-9一-龥]/.test(c)).length === 1;
}`]
]);

// 标题样例自测（用同步后的 snippet，逻辑与 shell.js 一致）
const snippet = readFileSync(ROOT + "tools/title-formula.snippet.js", "utf8");
const api = new Function("store", "pickedTitle", snippet + "\nreturn { titleIssues, fixTitle, titleLen };")({ tone: "hook", deliv: {} }, () => "");
const cases = [
  ["AI看一眼眼底照就能“算”心脏风险？ / 谷歌团队Nature论文 / 真能替代体检还是科研工具？", false, "上轮被误判超长：应无硬伤"],
  ["ChatGPT能帮医生“看片子”？ / OpenAI与梅奥诊所合作 / 是真突破还是营销？", false, "英文多：应无硬伤"],
  ["脑机接口能轻松减重？ / 康奈尔大学24人实验 / 是突破还是实验室演示？", true, "补引号 + 情绪词"],
  ["这款号称能让普通人三天学会弹钢琴的智能手套 / 某科技公司 / 是真的吗？", false, "首行超 16：应有硬伤"],
  ["染发就能采集脑电", true, "只有 1 行：应有硬伤"]
];
for (const [t, emo, why] of cases) {
  const out = api.fixTitle(t, emo);
  const r = api.titleIssues(out);
  const w = out.split(/\s*\/\s*/).map((x) => api.titleLen(x)).join(" | ");
  log.push("CASE " + why);
  log.push("  IN  " + t);
  log.push("  OUT " + out);
  log.push("      width=" + w + "  hard=[" + r.hard.join("；") + "]  soft=[" + r.soft.join("；") + "]");
}
writeFileSync(OUT, log.join("\n") + "\n", "utf8");
console.log("done -> " + OUT);
