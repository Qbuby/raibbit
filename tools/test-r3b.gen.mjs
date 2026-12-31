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
// ---- test-r3b：换选题（司美格鲁肽减重试验）验证数据卡说明；上面 87 行是 test-r3.mjs 的 vm 装载段 ----
const fsb = await import("node:fs");
const B_OUT = [];
let bPass = 0;
let bFail = 0;
const bCheck = (name, ok, detail) => { if (ok) bPass++; else bFail++; B_OUT.push((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  -> " + detail)); };
const bShow = (label, v) => B_OUT.push("      " + label + " => " + JSON.stringify(v));
const bRows = (v) => String(v == null ? "" : v).split(/\n+/).map((x) => x.trim()).filter(Boolean).map((r) => r.split("|"));
const bSema = "《新英格兰医学杂志》发表的一项大型临床试验：近 2000 名肥胖或超重的成年人每周注射一次司美格鲁肽，同时配合饮食和运动干预，68 周后平均减重 14.9%，安慰剂组只有 2.4%；但恶心、腹泻等胃肠道反应更常见，后续研究显示，停药一年后减掉的体重会回升约三分之二。";
const bInfo = { hook: "真有“打一针就瘦”的药？", body: bSema, sentences: [] };
const bFlat = bSema.replace(/\s/g, "");
const bFrom = (d) => bFlat.includes(String(d || "").replace(/[…\s]/g, ""));
const bC1 = A.fixCards("平均减重|14.9%|这药真能让人瘦吗？\n安慰剂组|2.4%|", bInfo);
bShow("14.9% + 2.4%", bC1);
const bR1 = bRows(bC1);
bCheck("14.9%：说明非空、不重复数字、不是问句、不等于标签", !!bR1[0] && !!bR1[0][2] && !/14\.9/.test(bR1[0][2]) && !/[？?]/.test(bR1[0][2]) && bR1[0][2] !== bR1[0][0], JSON.stringify(bR1[0]));
bCheck("2.4%：说明非空、不带数字、不等于标签", !!bR1[1] && !!bR1[1][2] && !/\d/.test(bR1[1][2]) && bR1[1][2] !== bR1[1][0], JSON.stringify(bR1[1]));
const bC2 = A.fixCards("受试者|近2000名|\n试验周期|68周|", bInfo);
bShow("2000名 + 68周", bC2);
const bR2 = bRows(bC2);
bCheck("2000名：说明取自正文、不带数字", !!bR2[0] && !!bR2[0][2] && !/\d/.test(bR2[0][2]) && bFrom(bR2[0][2]), JSON.stringify(bR2[0]));
bCheck("68周：说明非空", !!bR2[1] && !!bR2[1][2], JSON.stringify(bR2[1]));
const bAll = [...bR1, ...bR2];
bCheck("说明宽度都 ≤ 14", bAll.every((r) => A.vwOf(r[2] || "") <= 14), JSON.stringify(bAll.map((r) => r[2])));
bShow("模型 desc 带数字", A.fixCards("平均减重|14.9%|注射组68周平均减重14.9%", bInfo));
bShow("数值没有阿拉伯数字", A.fixCards("体重回升|三分之二|停药一年后", bInfo));
fsb.writeFileSync(new URL("./patch-r3b.test.txt", import.meta.url), B_OUT.join("\n") + "\n", "utf8");
console.log("R3B PASS " + bPass + " FAIL " + bFail);
