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
// ---- test-r4a：渲染前跨页数字去重改保守（第 4 轮）；上面 88 行是 test-r3.mjs 的 vm 装载段 ----
const fs4 = await import("node:fs");
const D_OUT = [];
let dPass = 0;
let dFail = 0;
const dCheck = (name, ok, detail) => { if (ok) dPass++; else dFail++; D_OUT.push((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  -> " + detail)); };
const rows4 = (v) => String(v == null ? "" : v).split(/\n+/).map((x) => x.trim()).filter(Boolean);
const keysIn = (t) => new Set(A.numHits(String(t == null ? "" : t)).map((h) => h.key));
const keyOf = (num) => [...keysIn(num)][0];
const hasNum = (p, num) => Object.entries(p.props).some(([k, v]) => k !== "title" && k !== "note" && keysIn(v).has(keyOf(num)));
const dumpP = (list) => list.map((p, i) => "P" + (i + 1) + " " + p.tpl.id + " " + Object.entries(p.props).filter(([k]) => k !== "note").map(([k, v]) => k + "=" + String(v).replace(/\n/g, " ⏎ ")).join(" | ")).join("\n      ");
const lastInfo = () => String(infos[infos.length - 1] || "");
const WL = "真有“打一针就瘦”的药？\n《新英格兰医学杂志》发表的一项大型临床试验：近 2000 名肥胖或超重的成年人每周注射一次司美格鲁肽，同时配合饮食和运动干预，68 周后平均减重 14.9%，安慰剂组只有 2.4%；但恶心、腹泻等胃肠道反应更常见，后续研究显示，停药一年后减掉的体重会回升约三分之二。\n本文是科技资讯，不构成医疗建议。";
const page = (id, props, extra) => ({ tpl: tplOf(id), info: infoOf(WL), props: { note: "NEJM", ...props }, ...(extra || {}) });

// 1) 第 2 轮 e2e 的减重选题：对照页、数据卡、流程、获益代价页都带 14.9%
const W = () => [
  page("illu-experiment", { title: "试验结果对照", leftTitle: "司美格鲁肽组", leftNote: "68周平均减重14.9%", rightTitle: "安慰剂组", rightNote: "平均减重2.4%" }),
  page("illu-data", { title: "关键数据", cards: "平均减重|14.9%|司美格鲁肽组68周\n安慰剂组|2.4%|同期对照" }),
  page("illu-flow", { title: "研究过程", steps: "每周注射:配合饮食运动\n68周后:平均减重14.9%\n停药1年:体重回升约2/3" }),
  page("illu-experiment", { title: "获益与代价", leftTitle: "获益", leftNote: "减重14.9%", rightTitle: "代价", rightNote: "胃肠反应更常见" })
];
const w = W();
const w0 = W();
A.dedupeNumbers(w, TEMPLATES);
D_OUT.push("      减重选题去重后：\n      " + dumpP(w), "      摘要：" + lastInfo());
dCheck("对照页 P1 左右两栏原样保留（数字都在）", w[0].props.leftNote === w0[0].props.leftNote && w[0].props.rightNote === w0[0].props.rightNote, J(w[0].props));
dCheck("P1 左右两栏不一样", w[0].props.leftNote !== w[0].props.rightNote, J(w[0].props));
dCheck("所有页模板不换", w.every((p, i) => p.tpl.id === w0[i].tpl.id), w.map((p) => p.tpl.id).join(","));
dCheck("没有页面多出正文句子（免责声明等）", w.every((p, i) => Object.entries(p.props).every(([k, v]) => !/科技资讯|医疗建议/.test(String(v)) || /科技资讯|医疗建议/.test(String(w0[i].props[k] || "")))), dumpP(w));
const lab = rows4(w[1].props.cards).map((r) => r.split("|")[0]);
dCheck("数据卡不多出行、标签不重复", rows4(w[1].props.cards).length <= 2 && new Set(lab).size === lab.length, J(w[1].props.cards));
dCheck("数据卡至少留 1 张有数值的卡", rows4(w[1].props.cards).some((r) => (r.split("|")[1] || "").trim()), J(w[1].props.cards));
dCheck("流程删掉含 14.9% 的那一步，还剩 2 步，2/3 原样", rows4(w[2].props.steps).length === 2 && !hasNum(w[2], "14.9%") && /2\/3/.test(String(w[2].props.steps)), J(w[2].props.steps));
dCheck("P4「减重14.9%」剥完只剩 2 个字 → 原样保留（不换句、不填「要点」）", w[3].props.leftNote === "减重14.9%" && w[3].props.leftTitle === "获益", J(w[3].props));
dCheck("摘要里写了「保留」", lastInfo().includes("保留"), lastInfo());

// 2) 第二个对照页剥了会两栏一样 → 两栏都原样保留
const T2 = [
  page("illu-experiment", { title: "结果", leftTitle: "用药组", leftNote: "减重14.9%（68周）", rightTitle: "安慰剂组", rightNote: "减重2.4%（68周）" }),
  page("illu-experiment", { title: "再看一遍", leftTitle: "用药组", leftNote: "平均减重14.9%", rightTitle: "安慰剂组", rightNote: "平均减重2.4%" })
];
A.dedupeNumbers(T2, TEMPLATES);
dCheck("第二个对照页：剥了两栏都成「平均减重」→ 两栏原样保留", T2[1].props.leftNote === "平均减重14.9%" && T2[1].props.rightNote === "平均减重2.4%", J(T2[1].props));

// 3) 固定页占了 14.9% → 对照页只剥一边会变成一边有数一边没数 → 原样保留
const T3 = [
  page("illu-data", { title: "关键数据", cards: "平均减重|14.9%|用药组68周" }, { fixed: true }),
  page("illu-experiment", { title: "对照", leftTitle: "用药组", leftNote: "平均减重14.9%", rightTitle: "安慰剂组", rightNote: "平均减重2.4%" })
];
A.dedupeNumbers(T3, TEMPLATES);
dCheck("固定页不动；对照页不剥成一边有数一边没数", T3[0].props.cards === "平均减重|14.9%|用药组68周" && T3[1].props.leftNote === "平均减重14.9%", J(T3.map((p) => p.props)));

// 4) 剥得通就剥：别页面板「AUC 0.70辅助」→「AUC辅助」，归属页（第一个对照页）原样
const T4 = [
  page("illu-experiment", { title: "AI 对比传统", leftTitle: "AI模型", leftNote: "AUC约0.70", rightTitle: "传统评分", rightNote: "接近但非替代" }),
  page("illu-experiment", { title: "潜力 vs 局限", leftTitle: "技术突破", leftNote: "AUC 0.70辅助", rightTitle: "当前局限", rightNote: "非替代诊断" })
];
A.dedupeNumbers(T4, TEMPLATES);
dCheck("别页面板剥完读得通 → 剥（AUC辅助），归属页保留 AUC约0.70", T4[0].props.leftNote === "AUC约0.70" && String(T4[1].props.leftNote).replace(/\s+/g, "") === "AUC辅助", J(T4.map((p) => p.props.leftNote)));

// 5) 剥数字跳过时间窗口和分数，数据照常剥
const fr = "体重回升约2/3";
dCheck("剥数字不碰分数：2/3 原样", A.stripNums(fr, keysIn(fr)) === fr, J(A.stripNums(fr, keysIn(fr))));
const tw4 = "68周后平均减重";
dCheck("剥数字不碰时间窗口：68周 原样", A.stripNums(tw4, keysIn(tw4)) === tw4, J(A.stripNums(tw4, keysIn(tw4))));
dCheck("剥数字照常剥数据：14.9%", A.stripNums("平均减重14.9%", keysIn("14.9%")) === "平均减重", J(A.stripNums("平均减重14.9%", keysIn("14.9%"))));

fs4.writeFileSync(new URL("./patch-r4a.test.txt", import.meta.url), D_OUT.join("\n") + "\n", "utf8");
console.log("R4A PASS " + dPass + " FAIL " + dFail);
