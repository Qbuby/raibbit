// 第三轮修复自测（不依赖浏览器）：出处按视觉宽度 + 词边界截断 / 彩色数据卡整理 / 跨页数字去重 / kitFit 词边界 / 文案阶段 plNumberGap
//   node tools/test-r3.mjs —— 明细写 tools/patch-r3.test.txt（UTF-8）；stdout 只打 ASCII 的 PASS/FAIL 计数（Windows 控制台中文会乱码）
// src/shell-anim.js 跑在 vm 里（window / document / StudioBridge / fetch 都是桩），从 RaibbitAnim.__test 取纯函数；
// kitFit 新旧两版对比（旧版是改之前的拷贝 tools/fixtures/kit.before-r3.mjs）；shell.js 只抠出 plNumberGap 那一段跑。
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { buildPrelude } from "../server/anim/kit.mjs";
import { buildPrelude as buildPreludeBefore } from "./fixtures/kit.before-r3.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "tools", "patch-r3.test.txt");
const log = [];
let pass = 0;
let fail = 0;
const J = (v) => JSON.stringify(v);
function check(name, ok, detail) {
  if (ok) pass++; else fail++;
  log.push(`${ok ? "PASS" : "FAIL"}  ${name}${detail != null && detail !== "" ? "\n        " + detail : ""}`);
}
const section = (t) => log.push("", "== " + t);

// ---------------------------------------------------------------- 原文 / 夹具 / 模板定义
const ORIGINAL = "震惊，AI 看一眼眼底照片就能算出心脏病风险？\n谷歌团队在《自然·生物医学工程》发表研究：用约 28.4 万名患者的眼底照片训练深度学习模型，预测 5 年内重大心血管事件的 AUC 约 0.70，与传统风险评分接近；但作者强调这是回顾性研究，不能替代体检和医生诊断。";
const HOOK2 = "28.4万患者数据是怎么用的？";
const infoOf = (body, hook = "") => ({ hook, body, sentences: String(body).split(/[。！？!?；;\n]+/).map((s) => s.trim()).filter(Boolean), title: hook || "" });
const FIXTURE = JSON.parse(readFileSync(join(ROOT, "tools", "fixtures", "e2e-illu2.templates.json"), "utf8"));
const TEMPLATES = JSON.parse(readFileSync(join(ROOT, "server", "anim", "templates.json"), "utf8"));
const tplOf = (id) => TEMPLATES.find((t) => t.id === id);
const NBE = "Nature Biomedical Engineering";
const ZH = "《自然·生物医学工程》";
const PNAS = "Proceedings of the National Academy of Sciences of the United States of America";

// ---------------------------------------------------------------- 在 vm 里跑 src/shell-anim.js
const infos = [];
const vmConsole = {
  log: () => {},
  info: (...a) => infos.push(a.map(String).join(" ")),
  warn: (...a) => infos.push("WARN " + a.map((x) => (x && x.stack) || String(x)).join(" ")),
  error: (...a) => infos.push("ERROR " + a.map((x) => (x && x.stack) || String(x)).join(" "))
};
const el = () => ({
  addEventListener() {}, removeEventListener() {}, setAttribute() {}, focus() {}, querySelector: () => null, querySelectorAll: () => [], closest: () => null,
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, style: {}, dataset: {}, hidden: false, disabled: false, textContent: "", innerHTML: "", className: "", value: ""
});
const studio = { slides: [], activeSlideIdx: 0, win: { w: 932, h: 574 } };
const SB = {
  getState: () => studio,
  stripMarkup: (s) => String(s || "").replace(/\[\/?(?:圈|红线|红|金|绿|荧光)\]/g, ""),
  toast() {}, showSlide() {}, sync() {},
  loadAssetFile(kind, file, opts) {
    const sl = studio.slides[opts && opts.idx];
    if (sl) { sl.srcName = file.name; sl.mediaType = "video"; sl.videoEl = { readyState: 4 }; }
  }
};
const renders = [];
const assetNames = new Map();
const reply = (data) => ({ ok: true, status: 200, text: async () => JSON.stringify(data), blob: async () => new Blob(["x"], { type: "video/mp4" }) });
async function fakeFetch(path, opts) {
  const p = String(path);
  if (p === "/api/anim/status") return reply({ raea: { found: true } });
  if (p === "/api/anim/templates") return reply({ items: TEMPLATES });
  if (p === "/api/anim/render") {
    const body = JSON.parse(opts.body);
    renders.push(body);
    const id = "a" + renders.length;
    assetNames.set(id, body.name);
    return reply({ asset: { id, name: body.name }, check: { passed: true, errors: 0, warns: 0, findings: [] } });
  }
  const m = p.match(/^\/api\/assets\/([^/]+)(\/file)?$/);
  if (m) return m[2] ? reply({}) : reply({ asset: { id: m[1], name: assetNames.get(m[1]) || "x.mp4", mime: "video/mp4" } });
  throw new TypeError("fetch failed: " + p);
}
const ctx = {
  console: vmConsole,
  document: { readyState: "complete", getElementById: () => el(), addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] },
  localStorage: { getItem: () => null, setItem() {} },
  performance, DOMException, File, Blob, fetch: fakeFetch,
  setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); if (ms >= 1000 && t.unref) t.unref(); return t; },
  clearTimeout, setInterval, clearInterval,
  StudioBridge: SB
};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(readFileSync(join(ROOT, "src", "shell-anim.js"), "utf8"), ctx, { filename: "shell-anim.js" });
const A = ctx.RaibbitAnim && ctx.RaibbitAnim.__test;
if (!A) { console.log("FATAL: RaibbitAnim.__test missing"); process.exit(1); }
// ---- test-r4b：问题 3（分数整体保留、对照页气泡缩放贴底、数据卡按卡片数量算宽度）；上面 88 行是 test-r3.mjs 的 vm 装载段 ----
const fs5 = await import("node:fs");
const E_OUT = [];
let ePass = 0;
let eFail = 0;
const eCheck = (name, ok, detail) => { if (ok) ePass++; else eFail++; E_OUT.push((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  -> " + detail)); };
const val = (cards) => String(cards || "").split("\n")[0].split("|")[1];
const NI = { body: "", sentences: [] };
const fc = (s) => A.fixCards(s, NI);
eCheck("分数整体当数值：约2/3 → 2/3", val(fc("停药1年后|约2/3|减重反弹")) === "2/3", J(fc("停药1年后|约2/3|减重反弹")));
eCheck("分数整体当数值：回升约2/3 → 2/3", val(fc("体重变化|回升约2/3|停药一年后")) === "2/3", J(fc("体重变化|回升约2/3|停药一年后")));
eCheck("全角斜杠也认：约1／4 → 1/4", val(fc("占比|约1／4|受试者")) === "1/4", J(fc("占比|约1／4|受试者")));
eCheck("普通数值不受影响：14.9%", val(fc("平均减重|14.9%|用药组")) === "14.9%", J(fc("平均减重|14.9%|用药组")));
eCheck("小数不当分数：0.70", /^0\.70?$/.test(val(fc("AUC|0.70|接近传统评分"))), J(fc("AUC|0.70|接近传统评分")));
const EXP = fs5.readFileSync(new URL("../server/anim/compositions/illu-experiment.tsx", import.meta.url), "utf8");
const DAT = fs5.readFileSync(new URL("../server/anim/compositions/illu-data.tsx", import.meta.url), "utf8");
const KIT = fs5.readFileSync(new URL("../server/anim/kit.mjs", import.meta.url), "utf8");
eCheck("对照页气泡贴底，不再从顶部挂", /bottom: Math\.round\(16 \* u\)/.test(EXP) && !/top: y/.test(EXP) && !/y=\{px\(30\)\}/.test(EXP), "");
eCheck("对照页气泡的字号、内边距、最大宽度跟画布缩放", /fontSize: Math\.round\(t\.size \* u\)/.test(EXP) && /maxWidth: Math\.round\(\(fitW \+ 38\) \* u\)/.test(EXP), "");
eCheck("对照页气泡文字按面板实际宽度排（右栏不顶出面板）", /const fitW = Math\.max\(160, Math\.min\(288, Math\.floor\(panelW - 4 - x0 - 50\)\)\)/.test(EXP) && /<Bubble x0=\{150\}/.test(EXP) && /<Bubble x0=\{180\}/.test(EXP), "");
eCheck("烧杯和人物图标跟画布缩放", /width=\{Math\.round\(120 \* kitU\(\)\)\}/.test(EXP) && /width=\{Math\.round\(150 \* kitU\(\)\)\}/.test(EXP), "");
const padX = Number((KIT.match(/KIT_PAD_X\s*=\s*(\d+)/) || [])[1] || 60);
const fitW = (n) => Math.max(200, Math.min(560, Math.floor((1080 - 2 * padX - 20 * (n - 1)) / n) - 50));
eCheck("数据卡按卡片数量算宽度：3 张时 ≤ 260、1 张时 ≥ 500", fitW(3) <= 260 && fitW(1) >= 500, "padX=" + padX + " fitW=" + [1, 2, 3].map(fitW).join("/"));
eCheck("数据卡的数值和说明都按 fitW 排", /kitFit\(value, fitW, 1, 92, 56\)/.test(DAT) && /kitFit\(desc, fitW, 2, 44, 40\)/.test(DAT) && /fitW=\{cardFitW\(cards\.length\)\}/.test(DAT), "");
E_OUT.push("      padX=" + padX + " fitW(1/2/3)=" + [1, 2, 3].map(fitW).join("/"));
fs5.writeFileSync(new URL("./patch-r4b.test.txt", import.meta.url), E_OUT.join("\n") + "\n", "utf8");
console.log("R4B PASS " + ePass + " FAIL " + eFail);
