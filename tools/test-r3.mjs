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

// ---------------------------------------------------------------- kit：新旧两版 kitFit（只取纯函数那一段：kitStr … kitFit）
const kitOf = (prelude) => {
  const a = prelude.indexOf("function kitStr(");
  const b = prelude.indexOf("function kitHeadFit(");
  return new Function(prelude.slice(a, b) + "\nreturn { kitFit, kitWrap, kitWidth };")();
};
const K = kitOf(buildPrelude());
const K0 = kitOf(buildPreludeBefore());

// ---------------------------------------------------------------- shell.js：抠出 plNumberGap 那一段单独跑（store 用桩）
const shellSrc = readFileSync(join(ROOT, "src", "shell.js"), "utf8");
const g0 = shellSrc.indexOf("/* ---- 跨页数字去重（文案阶段）");
const g1 = shellSrc.indexOf("/* ---- 跨页数字去重 end ---- */");
const store = { deliv: null };
const G = new Function("store", shellSrc.slice(g0, g1) + "\nreturn { plNumberGap, plNumHits, plCardTexts };")(store);

// ---------------------------------------------------------------- 断言工具
const rowsOf = (s) => String(s == null ? "" : s).split(/\n+/).map((x) => x.trim()).filter(Boolean);
const keysOf = (text) => A.numHits(text).map((h) => h.key);
const COUNT_KEYS = ["cards", "steps", "leftTitle", "leftNote", "rightTitle", "rightNote", "label"];
function pageNums(props) {
  const set = new Set();
  for (const k of COUNT_KEYS) if (props && props[k] != null) for (const key of keysOf(props[k])) set.add(key);
  return set;
}
/** 截断结果（以「…」结尾）必须是原文前缀（忽略空白），且切点不在拉丁词 / 数字中间、不把数字和「万」拆开 */
function wordSafe(src, out) {
  const t = String(out).replace(/…$/, "");
  if (t === String(out)) return true;
  let p = 0;
  for (const ch of t) {
    if (/\s/.test(ch)) { while (p < src.length && /\s/.test(src[p])) p++; continue; }
    while (p < src.length && src[p] !== ch && /\s/.test(src[p])) p++;
    if (src[p] !== ch) return false;
    p++;
  }
  const prev = src[p - 1] || "";
  const next = src[p] || "";
  const tok = /[^\s\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3000-\u303F]/;
  // 切在词里：下一个是字母数字、前一个是拉丁串里的字符（「Sci|ences」「0.|70」）；或前一个是字母数字、后面是「.70」「-19」这种串内标点
  if (/[A-Za-z0-9]/.test(next) && tok.test(prev)) return false;
  if (/[A-Za-z0-9]/.test(prev) && /[.,'’\-]/.test(next) && /[A-Za-z0-9]/.test(src[p + 1] || "")) return false;
  return !(/[0-9]/.test(prev) && /[万亿千百％%]/.test(next));
}
function assertUnique(list, label) {
  const where = new Map();
  list.forEach((p, i) => { for (const k of pageNums(p.props)) { if (!where.has(k)) where.set(k, []); where.get(k).push(i + 1); } });
  const dup = [...where.entries()].filter(([, pages]) => pages.length > 1);
  check(`${label}：每个数字只在一页出现`, dup.length === 0, J([...where.entries()]));
}
const dump = (list) => list.map((p, i) => `P${i + 1} ${p.tpl ? p.tpl.id : p.template} ${J(p.props)}`).join("\n                ");

// ================================================================ 1 出处
section("1 出处：按视觉宽度计数 + 词边界截断");
check("kitStrSafe(…, 24) 完整保留「Nature Biomedical Engineering」", A.kitStrSafe(NBE, 24) === NBE, A.kitStrSafe(NBE, 24));
check("kitStrSafe(…, 24) 完整保留「《自然·生物医学工程》」", A.kitStrSafe(ZH, 24) === ZH, A.kitStrSafe(ZH, 24));
const pn = A.kitStrSafe(PNAS, 24);
check("kitStrSafe 截 PNAS 全称：落在词边界、带「…」、视觉宽 ≤ 24", pn.endsWith("…") && wordSafe(PNAS, pn) && A.vwOf(pn) <= 24, `${pn}  (vw=${A.vwOf(pn)})`);
const cz = A.clipW("谷歌团队在《自然·生物医学工程》发表研究", 10);
check("clipW 不留没配对的「《」", cz === "谷歌团队在…", cz);
const cn = A.clipW("样本约 28.4万名患者的眼底照片", 5.5);
check("clipW 不切开数字、不把数字和「万」拆开", wordSafe("样本约 28.4万名患者的眼底照片", cn), cn);
for (const id of ["illu-experiment", "illu-data", "illu-flow"]) {
  const v = A.propsFromCard(tplOf(id), { type: "x", kicker: "测试", source: NBE, leftTitle: "AI模型", leftNote: "与传统评分接近", rightTitle: "传统评分", rightNote: "接近但非替代", value: "0.70", label: "AUC", steps: ["回顾性研究:不能替代诊断", "模型训练:深度学习"] }, infoOf(ORIGINAL));
  check(`propsFromCard(${id}).note 完整`, v.note === NBE, v.note);
}
const vz = A.propsFromCard(tplOf("illu-data"), { source: ZH, value: "0.70", label: "AUC" }, infoOf(ORIGINAL));
check("propsFromCard 中文出处完整", vz.note === ZH, vz.note);
const ap = A.autoProps(tplOf("illu-experiment"), infoOf(ORIGINAL), "示意图，出处 Nature Biomedical Engineering, 2024");
check("autoProps 从画面提示里取期刊全称（不再只取「Nature」）", ap.note === NBE, ap.note);
const ap2 = A.autoProps(tplOf("illu-flow"), infoOf(ORIGINAL), "示意图：研究发表于《自然·生物医学工程》");
check("autoProps 取《》里的全称", ap2.note === ZH, ap2.note);
for (const s of [NBE, ZH, "本文为科技前沿资讯科普，不构成医疗建议"]) {
  const f = K.kitFit(s, 880, 1, 40, 34);
  check(`模板出处 kitFit(880, 1, 40, 34) 一行放下「${s}」`, f.lines.length === 1 && f.lines[0] === s, J(f));
}
const fp = K.kitFit(PNAS, 880, 1, 40, 34);
check("模板出处 kitFit 截 PNAS 全称落在词边界", fp.lines.length === 1 && fp.lines[0].endsWith("…") && wordSafe(PNAS, fp.lines[0]), J(fp));

// ================================================================ 2 数据卡
section("2 数据卡（illu-data 的 cards：label|value|desc）");
const infoP2 = infoOf(ORIGINAL, HOOK2);
const card2 = { type: "metric", kicker: "训练数据规模", source: NBE, value: "28.4万患者", label: "眼底照片" };
const v2 = A.propsFromCard(tplOf("illu-data"), card2, infoP2);
log.push("        propsFromCard cards = " + J(v2.cards));
const r2 = rowsOf(v2.cards).map((r) => r.split("|"));
check("只给一张 value「28.4万患者」→ 输出 2 张卡", r2.length === 2, J(r2));
check("第 1 张 value「28.4万」", !!r2[0] && r2[0][1] === "28.4万", J(r2[0]));
check("第 1 张 label 含「患者」或保留原 label", !!r2[0] && (r2[0][0].includes("患者") || r2[0][0] === "眼底照片"), r2[0] && r2[0][0]);
check("第 1 张 desc 接着大数字往下读（不重复 28.4、不是问句、取自正文）", !!r2[0] && !!r2[0][2] && !/28\.4/.test(r2[0][2]) && !/[？?]/.test(r2[0][2]) && ORIGINAL.replace(/\s/g, "").includes(r2[0][2].replace(/[…\s]/g, "")), r2[0] && r2[0][2]);
check("第 2 张是 AUC「0.70」", !!r2[1] && r2[1][0] === "AUC" && r2[1][1] === "0.70", J(r2[1]));
check("desc 视觉宽都 ≤ 14", r2.every((r) => A.vwOf(r[2] || "") <= 14), r2.map((r) => A.vwOf(r[2] || "")).join(","));
const v2b = A.propsFromCard(tplOf("illu-data"), { type: "metric", rows: ["眼底照片|28.4万患者|28.4万患者数据是怎么用的？"] }, infoP2);
check("rows 路径同样整理（28.4万 + AUC 0.70）", rowsOf(v2b.cards).length === 2 && /\|28\.4万\|/.test(v2b.cards) && /AUC\|0\.70\|/.test(v2b.cards), J(v2b.cards));
const v2c = A.autoProps(tplOf("illu-data"), infoP2, "");
check("autoProps 路径（没给 card）也整理：有 28.4万 和 0.70，没有「—」占位卡", /\|28\.4万\|/.test(v2c.cards) && /\|0\.70\|/.test(v2c.cards) && !/\|—\|/.test(v2c.cards), J(v2c.cards));
const fy = A.fixCards("AUC|约0.70|", infoOf(""));
check("「约0.70」→ value「0.70」", fy.split("|")[1] === "0.70", fy);
const fa = A.fixCards("|AUC 0.70|", infoOf("")).split("|");
check("「AUC 0.70」→ value「0.70」，label 为空时用「AUC」", fa[0] === "AUC" && fa[1] === "0.70", fa.join("|"));
const tw = A.fixCards("", infoOf("随访 5 年内，风险升高 30%。"));
check("补卡跳过「5 年内」这类时间窗口（正文还有别的数字）", /\|30%\|/.test(tw) && !/\|5年\|/.test(tw), J(tw));
const one = A.fixCards("", infoOf("研究随访了 5 年。"));
check("正文只有这一个数字时，时间窗口照样补", /\|5年\|/.test(one), J(one));
const yr = A.fixCards("", infoOf("该研究 2024 年发表，覆盖 12 家医院。"));
check("补卡不拿年份", !/2024/.test(yr) && /\|12\|/.test(yr), J(yr));
const hk = A.fixCards("要点|12%|这是真的吗？", { hook: "这是真的吗？", body: "", sentences: [] });
check("正文里找不到分句、模型给的 desc 是问句 → 留空", rowsOf(hk)[0].split("|")[2] === "", J(hk));
const bodyKeys = new Set(keysOf(ORIGINAL));
const allCards = [v2.cards, v2b.cards, v2c.cards].join("\n");
check("卡片上的数字都能在正文里找到（不编造）", rowsOf(allCards).every((r) => keysOf(r.split("|")[1]).every((k) => bodyKeys.has(k))), J(allCards));

// ================================================================ 3 跨页数字去重
section("3 跨页数字去重：夹具 tools/fixtures/e2e-illu2.templates.json（每页正文用原文）");
const plans = FIXTURE.map((x, i) => {
  const tpl = tplOf(x.tpl);
  const info = infoOf(ORIGINAL, i === 1 ? HOOK2 : "");
  // 新流水线里 propsFromCard / autoProps 的出参都会先过 finishProps（数据卡整理），再去重
  return { tpl, info, caption: "", props: A.finishProps(tpl, { ...x.props }, info) };
});
log.push("        去重前：" + dump(plans));
const rep = A.dedupeNumbers(plans, TEMPLATES);
log.push("        去重后：" + dump(plans));
log.push("        摘要：" + infos[infos.length - 1]);
assertUnique(plans, "夹具");
const p2 = pageNums(plans[1].props);
check("P2 有 28.4万；0.70 只留在一页（第 4 轮：对照页优先）", p2.has("284000|") && plans.filter((p) => pageNums(p.props).has("0.7|")).length === 1, J([...p2]) + " 0.70@" + plans.map((p, i) => (pageNums(p.props).has("0.7|") ? "P" + (i + 1) : "")).join(""));
check("没有空列表（cards ≥ 1 行、steps ≥ 2 行）", plans.every((p) => (p.props.cards == null || rowsOf(p.props.cards).length >= 1) && (p.props.steps == null || rowsOf(p.props.steps).length >= 2)), plans.map((p) => p.tpl.id + ":" + rowsOf(p.props.cards || p.props.steps || "").length).join(" "));
const broken = (s) => {
  const t = String(s == null ? "" : s).trim();
  const units = (t.match(/[\u4e00-\u9fff]/g) || []).length + (t.match(/[A-Za-z]+/g) || []).length + (t.match(/\d+(?:\.\d+)?/g) || []).length;   // 第 4 轮：数字也算内容，归属页原样保留的「AUC约0.70」不算残缺
  return !t || units < 3 || /^[，。、；：,.;:!?！？)）]|[，、；：,;:(（《“]$/.test(t) || /(^|[^\u4e00-\u9fff])[约达仅超近≈~]$|^[约达仅超近≈~]/.test(t) || /[（(]\s*[）)]/.test(t);
};
const SCAL = ["leftTitle", "leftNote", "rightTitle", "rightNote"];
const brokenList = (list) => list.flatMap((p, i) => SCAL.filter((k) => p.props[k] != null && broken(p.props[k])).map((k) => `P${i + 1}.${k}=${p.props[k]}`));
check("没有残缺的标量字段（非空、不剩落单的修饰词 / 标点、至少 3 个汉字或拉丁词）", brokenList(plans).length === 0, brokenList(plans).join("；") || SCAL.map((k) => plans.map((p) => p.props[k]).filter(Boolean).join("/")).join(" | "));
check("title / note 不参与也不改", plans.every((p, i) => p.props.title === FIXTURE[i].props.title && p.props.note === FIXTURE[i].props.note));
check("返回值和控制台摘要都有", rep && rep.dups.length === 2 && infos.some((s) => s.startsWith("[raibbit-anim] 跨页数字去重")), J(rep));

section("3b 去重（第 4 轮·保守）：数字在两个对照页的面板里 → 留在第一个对照页，不再搬进别页数据卡");
const infoNoAuc = infoOf("用约 28.4 万名患者的眼底照片训练深度学习模型，但这是回顾性研究。");
const plansB = [
  { tpl: tplOf("illu-experiment"), info: infoOf(ORIGINAL), props: { title: "AI 对比传统", leftTitle: "AI模型", leftNote: "AUC约0.70", rightTitle: "传统评分", rightNote: "接近但非替代", note: NBE } },
  { tpl: tplOf("illu-data"), info: infoNoAuc, props: { title: "训练数据规模", cards: "训练样本|28.4万|名患者眼底照片", note: NBE } },
  { tpl: tplOf("illu-experiment"), info: infoOf(ORIGINAL), props: { title: "潜力 vs 局限", leftTitle: "技术突破", leftNote: "AUC 0.70辅助", rightTitle: "当前局限", rightNote: "非替代诊断", note: NBE } }
];
A.dedupeNumbers(plansB, TEMPLATES);
log.push("        结果：" + dump(plansB));
assertUnique(plansB, "搬行");
const rowsB = rowsOf(plansB[1].props.cards);
check("数据卡页不再多出搬进来的行（仍是 1 行）", rowsB.length === 1 && !rowsB.some((r) => /0\.70/.test(r)), J(rowsB));
check("0.70 留在第一个对照页 P1 的左栏", /0\.70/.test(plansB[0].props.leftNote), J(plansB[0].props));
check("搬行后其他页标量不残缺", brokenList(plansB).length === 0, brokenList(plansB).join("；"));

section("3c 去重（第 4 轮·保守）：删了会空、剥了没数值 → 原样保留，不换模板");
const plansC = [
  { tpl: tplOf("illu-data"), info: infoOf(ORIGINAL), props: { title: "关键数据", cards: "AUC|0.70|与传统风险评分接近\n训练样本|28.4万|名患者眼底照片", note: NBE } },
  { tpl: tplOf("illu-data"), info: infoOf(ORIGINAL), props: { title: "预测效果", cards: "AUC|0.70|预测心血管事件", note: NBE } }
];
A.dedupeNumbers(plansC, TEMPLATES);
log.push("        结果：" + dump(plansC));
// 第 4 轮起这里允许留重复：删了会空、剥了没数值，保守地原样保留
check("P2 模板不换、那张卡原样保留", plansC[1].tpl.id === "illu-data" && plansC[1].props.cards === "AUC|0.70|预测心血管事件", plansC[1].tpl.id + " " + J(plansC[1].props));
check("摘要里写了「保留」", String(infos[infos.length - 1]).includes("保留"), infos[infos.length - 1]);
let threw = null;
try {
  A.dedupeNumbers([null, { tpl: null, props: null }, { tpl: tplOf("illu-data"), props: { cards: "" }, info: {} }, { tpl: tplOf("illu-flow"), props: { steps: 5 } }], TEMPLATES);
  A.dedupeNumbers(undefined);
  A.fixCards(undefined, undefined);
  A.finishProps(null, null, null);
} catch (e) { threw = e; }
check("缺字段 / 空参数不抛错", !threw, threw && threw.stack);

section("3d autoGenerateAll 全链路（StudioBridge / fetch 用桩）：先算全部页参数 → 去重 → 逐页渲染");
const CARDS = [
  { type: "compare", kicker: "AI眼底预测 vs 传统评分", source: NBE, leftTitle: "AI模型", leftNote: "AUC约0.70", rightTitle: "传统评分", rightNote: "接近但非替代" },
  { type: "metric", kicker: "训练数据规模", source: NBE, value: "28.4万患者", label: "眼底照片" },
  { type: "flow", kicker: "研究阶段", source: NBE, steps: ["回顾性研究:28.4万患者数据", "模型训练:深度学习预测", "AUC 0.70:接近传统评分"] },
  { type: "compare", kicker: "潜力 vs 局限", source: NBE, leftTitle: "技术突破", leftNote: "AUC 0.70辅助", rightTitle: "当前局限", rightNote: "非替代诊断" }
];
studio.slides = [0, 1, 2, 3].map((i) => ({ id: "s" + (i + 1), name: "P" + (i + 1), dur: 4, copy: (i === 1 ? "[红]" + HOOK2 + "[/红]\n" : "") + ORIGINAL }));
const animSlides = studio.slides.map((sl, i) => ({ idx: i, slideId: sl.id, name: sl.name, caption: "", card: CARDS[i] }));
const results = await ctx.RaibbitAnim.autoGenerateAll(animSlides, () => {});
log.push("        渲染请求：" + dump(renders));
log.push("        摘要：" + infos.filter((s) => s.startsWith("[raibbit-anim]")).slice(-1)[0]);
check("4 页都渲染成功", results.length === 4 && results.every((r) => r.ok), J(results.map((r) => (r.ok ? "ok" : r.error))));
check("出处完整：Nature Biomedical Engineering", renders.length === 4 && renders.every((r) => r.props.note === NBE), renders.map((r) => r.props.note).join(" | "));
assertUnique(renders, "全链路");
const p2r = pageNums(renders[1] && renders[1].props);
check("全链路：P2 有 28.4万，0.70 留在对照页 P1", p2r.has("284000|") && !!renders[0] && pageNums(renders[0].props).has("0.7|"), renders[1] && J(renders[1].props.cards));
check("全链路没有残缺的标量字段", brokenList(renders).length === 0, brokenList(renders).join("；"));
check("没有 WARN / ERROR", !infos.some((s) => /^(WARN|ERROR)/.test(s)), infos.filter((s) => /^(WARN|ERROR)/.test(s)).join("\n"));

// ================================================================ 4 kitFit
section("4 kitFit：截断分支加词边界回退，其它行为不变");
const wbBad = [];
for (const w of [150, 200, 288, 300, 420, 555, 620, 880]) for (const ml of [1, 2]) for (const [mx, mn] of [[56, 44], [44, 40], [40, 34]]) {
  const f = K.kitFit(PNAS, w, ml, mx, mn);
  if (!wordSafe(PNAS, f.lines.join(" "))) wbBad.push(`${w}/${ml}/${mx}-${mn}: ${J(f.lines)}`);
}
check("拉丁长串截断不切半个词（8 种宽 × 2 种行数 × 3 档字号）", wbBad.length === 0, wbBad.slice(0, 3).join(" ; ") || "880/1/40-34: " + J(K.kitFit(PNAS, 880, 1, 40, 34).lines) + "  改前: " + J(K0.kitFit(PNAS, 880, 1, 40, 34).lines));
const f1 = K.kitFit("正常进食速度", 288, 2, 56, 44);
check("「正常进食速度」(288, 2, 56, 44) 仍是一行", f1.lines.length === 1 && f1.lines[0] === "正常进食速度", J(f1));
const f2 = K.kitFit("AUC 0.70辅助", 288, 2, 56, 44);
check("「AUC 0.70辅助」不被重排（与改前一致）", J(f2) === J(K0.kitFit("AUC 0.70辅助", 288, 2, 56, 44)) && J(f2.lines) === J(["AUC 0.70", "辅助"]), J(f2));
const CORPUS = ["正常进食速度", "AUC 0.70辅助", NBE, ZH, "本文为科技前沿资讯科普，不构成医疗建议", PNAS, "28.4万名患者眼底照片", "AI 看一眼眼底照片就能算出心脏病风险", "预测 5 年内重大心血管事件的 AUC 约 0.70", "COVID-19 vaccine efficacy reached 95% in phase III trials", "接近但非替代", "GPT-4o 与 Claude 3.5 Sonnet 的推理能力对比", "用约 28.4 万名患者的眼底照片训练深度学习模型", "非替代诊断", "Science Advances", "这顿进食量·非体重", "信号连大脑"];
let same = 0;
const diff = [];
for (const s of CORPUS) for (const w of [120, 200, 288, 300, 420, 620, 880]) for (const ml of [1, 2]) for (const [mx, mn] of [[56, 44], [44, 40], [40, 34], [92, 56]]) {
  const a = K0.kitFit(s, w, ml, mx, mn);
  const b = K.kitFit(s, w, ml, mx, mn);
  if (J(a) === J(b)) { same++; continue; }
  const truncated = (a.lines[a.lines.length - 1] || "").endsWith("…") && !wordSafe(s, a.lines.join(" "));
  if (truncated && wordSafe(s, b.lines.join(" "))) continue;   // 只允许「改前切了半个词」的截断结果不同
  diff.push(`${s} ${w}/${ml}/${mx}-${mn}: ${J(a)} → ${J(b)}`);
}
check(`其它情况新旧 kitFit 逐字一致（${same} 组一致；不同的都是改前切了半个词的截断）`, diff.length === 0, diff.slice(0, 3).join(" ; "));

// ================================================================ 5 文案阶段
section("5 文案阶段 plNumberGap（从 src/shell.js 抠出来跑）");
store.deliv = { ps: CARDS.map((card) => ({ hook: "", body: "", card })) };
const gaps0 = G.plNumberGap(0);
log.push("        " + gaps0.join("\n        "));
check("第一轮：2 条差距", gaps0.length === 2, J(gaps0));
check("0.70 那条与约定格式一致", gaps0[0] === "数字「0.70」在 P1、P3、P4 的 card 里重复：同一数字只许出现在一页（核心数字放 P2 数据卡），其他页改讲定性对照 / 研究阶段 / 代价", gaps0[0]);
check("28.4万 那条：P2、P3", /^数字「28\.4万」在 P2、P3 的 card 里重复/.test(gaps0[1] || ""), gaps0[1]);
check("重写过一轮（round 1、2）不再算差距", G.plNumberGap(1).length === 0 && G.plNumberGap(2).length === 0);
store.deliv = { ps: [{ card: null }, {}, { card: "字符串" }, { card: { type: "metric" } }, null] };
check("card 缺失 / 不是对象不报错、不算差距", G.plNumberGap(0).length === 0);
store.deliv = undefined;
check("store.deliv 缺失不报错", G.plNumberGap(0).length === 0);
const SAMPLES = ["28.4 万名患者", "28.4万人", "约0.70", "AUC 0.7", "5 年内", "2025 年", "GPT-4 与 COVID-19", "提升 30%", "3.5 倍", "12 万元", "P2 数据卡", "5-10 年"];
check("shell.js 与 shell-anim.js 的数字归一一致", SAMPLES.every((s) => J(G.plNumHits(s).map((h) => h.key)) === J(A.numHits(s).map((h) => h.key))), SAMPLES.map((s) => s + "→" + A.numHits(s).map((h) => h.disp).join("/")).join("  "));

// ---------------------------------------------------------------- 输出
log.unshift(`patch-r3 自测  ${new Date().toISOString()}  PASS ${pass} / FAIL ${fail}`);
writeFileSync(OUT, log.join("\n") + "\n", "utf8");
console.log(`PASS ${pass} FAIL ${fail} -> tools/patch-r3.test.txt`);
process.exitCode = fail ? 1 : 0;
