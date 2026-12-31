// 把 e2e 日志压成一份短摘要（UTF-8，约 2KB 内）：结果、去重日志、每页模板和关键 props、跨页数字重复检查
// 用法：node tools/e2e-summary.mjs <e2e.log> <summary.txt>
import { readFileSync, writeFileSync } from "node:fs";

const [, , logPath = "tools/e2e-r3.log", outPath = "tools/e2e-r3.summary.txt"] = process.argv;
const lines = readFileSync(logPath, "utf8").split(/\r?\n/);
const grab = (tag) => {
  const key = " " + tag + " ";
  const l = lines.find((x) => x.includes(key));
  return l ? l.slice(l.indexOf(key) + key.length) : "";
};
const cut = (s, n) => {
  const a = [...String(s ?? "")];
  return a.length > n ? a.slice(0, n).join("") + "…" : a.join("");
};
const NUM = /(-?\d+(?:\.\d+)?)\s*(%|％|个百分点|倍|万亿|亿|万|周|个月|年|天|小时|分钟|人|名|例|项|次)?/g;
const nums = (t) => {
  const o = [];
  for (const m of String(t ?? "").matchAll(NUM)) {
    const v = Number(m[1]);
    if (!Number.isFinite(v)) continue;
    const u = m[2] === "％" ? "%" : m[2] || "";
    if ((u === "年" || !u) && Number.isInteger(v) && v >= 1800 && v <= 2100) continue;
    o.push(v + u);
  }
  return o;
};

const out = [];
out.push("FINAL " + cut(grab("FINAL"), 240));
out.push("ERRS " + cut(grab("ERRS"), 160));
out.push("INFOS " + cut(grab("INFOS"), 320));
const states = lines.filter((x) => x.includes(" STATE "));
if (states.length) out.push("LAST_STATE " + cut(states[states.length - 1].replace(/^.*? STATE /, ""), 200));
let pages = [];
try {
  pages = JSON.parse(grab("TEMPLATES") || "[]");
} catch (e) {
  out.push("TEMPLATES_PARSE_FAIL " + e.message);
}
const seen = new Map();
pages.forEach((pg, i) => {
  const p = (pg && pg.props) || {};
  out.push(`P${i + 1} ${pg && pg.tpl} | title=${cut(p.title, 16)} | note=${cut(p.note, 32)}`);
  const keys = Object.keys(p).filter((k) => k !== "title" && k !== "note" && String(p[k]).trim());
  for (const k of keys) out.push(`  ${k}: ${cut(String(p[k]).replace(/\s*\n\s*/g, " ⏎ "), 90)}`);
  for (const n of new Set(keys.flatMap((k) => nums(p[k])))) seen.set(n, [...(seen.get(n) || []), i + 1]);
});
const fmt = ([n, ps]) => `${n}@P${ps.join("/P")}`;
const dups = [...seen].filter(([, ps]) => ps.length > 1);
out.push("NUMS " + ([...seen].map(fmt).join(" ") || "none"));
out.push("DUPS " + (dups.length ? dups.map(fmt).join(" ") : "none"));
writeFileSync(outPath, out.join("\n") + "\n", "utf8");
console.log(`summary -> ${outPath} pages=${pages.length} dups=${dups.length} bytes=${Buffer.byteLength(out.join("\n"))}`);
