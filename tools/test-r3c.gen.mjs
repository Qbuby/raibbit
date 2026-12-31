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
// ---- test-r3c：去重只管数据 + 剥数字后收拾残局；上面 87 行是 test-r3.mjs 的 vm 装载段 ----
const fsc = await import("node:fs");
const C_OUT = [];
let cPass = 0;
let cFail = 0;
const cCheck = (name, ok, detail) => { if (ok) cPass++; else cFail++; C_OUT.push((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  -> " + detail)); };
const cHit = (t, re) => A.numHits(t).find((h) => re.test(t.slice(h.index)));
cCheck("68周 不参与去重", A.dedupable("需饮食运动+68周", cHit("需饮食运动+68周", /^68/)) === false, "");
cCheck("1年后 不参与去重", A.dedupable("停药1年后", cHit("停药1年后", /^1/)) === false, "");
cCheck("2/3 的 2 不参与去重", A.dedupable("回升约2/3", cHit("回升约2/3", /^2/)) === false, "");
cCheck("2/3 的 3 不参与去重", A.dedupable("回升约2/3", cHit("回升约2/3", /^3/)) === false, "");
cCheck("14.9% 参与去重", A.dedupable("平均减重14.9%", cHit("平均减重14.9%", /^14/)) === true, "");
const cs = [["平均14.9%减重", "平均减重"], ["需饮食运动+68周", "需饮食运动"], ["反弹2/3+胃肠反应", "反弹+胃肠反应"], ["打一针就瘦", "打一针就瘦"]];
for (const [inp, want] of cs) { const got = A.stripNums(inp, null); cCheck("剥数字收拾：" + inp + " → " + want, got === want, JSON.stringify(got)); }
const cCard = String(A.fixCards("司美格鲁肽组|14.9%|是平均值", { body: "", sentences: [] }));
cCheck("说明去掉开头的「是」", /\|平均值$/.test(cCard.split("\n")[0]), JSON.stringify(cCard));
fsc.writeFileSync(new URL("./patch-r3c.test.txt", import.meta.url), C_OUT.join("\n") + "\n", "utf8");
console.log("R3C PASS " + cPass + " FAIL " + cFail);
