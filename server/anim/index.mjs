// 代码动画：模板库（内置 + 用户/AI 自定义）+ raea 渲染编排。
// 模板是自包含的 TSX（只能 import "raea" / "react"），渲染前把套件（kit.mjs 的 buildPrelude）拼在源码顶部。
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPrelude, DEFAULT_SIZE, FPS } from "./kit.mjs";
import { findRaea, parseRenderStatus, runRaea } from "../lib/raea.mjs";
import { findFfmpeg } from "../lib/music.mjs";
import { spawn } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const BUILTIN_DIR = join(HERE, "compositions");
const MANIFEST = join(HERE, "templates.json");
const JOBS_ROOT = join(tmpdir(), "raibbit-anim");
const MAX_SOURCE = 60000;
const MAX_SECONDS = 30;
const RENDER_TIMEOUT_MS = 240000;
const PREVIEW_SECONDS = 4;   // 模板缩略图：用示例参数渲 4 秒片子、取八成处那一帧（入场动画都走完了）
const PREVIEW_AT = 0.8;
// 套件内联进每个模板，模板里再定义这些名字就是重复声明
const KIT_NAMES = ["KIT", "KIT_CSS", "KIT_FPS", "KIT_W", "KIT_H", "KIT_FACE", "KIT_PAD_X", "KIT_PAD_Y", "KIT_INNER", "KIT_NO_START", "KitDrift", "KitHead", "KitLines", "kitMetadata", "kitU", "kitStr", "kitList", "kitNum", "kitEmChar", "kitWidth", "kitAtoms", "kitWrap", "kitFit", "kitHeadFit"];

function fail(status, message, extra) {
  const err = new Error(message);
  err.status = status;
  Object.assign(err, extra || {});
  return err;
}

async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, "utf8")); } catch { return fallback; }
}

const customDir = (dataDir) => join(dataDir, "anim", "templates");
const propRow = (p) => ({
  key: String(p.key || "").slice(0, 32),
  label: String(p.label || p.key || "").slice(0, 24),
  type: ["text", "textarea", "number", "select"].includes(p.type) ? p.type : "text",
  placeholder: p.placeholder ? String(p.placeholder).slice(0, 80) : "",
  default: p.default === undefined ? null : p.default,
  min: Number.isFinite(p.min) ? p.min : null,
  max: Number.isFinite(p.max) ? p.max : null,
  maxLen: Number.isFinite(p.maxLen) ? p.maxLen : null,
  required: p.required === true,
  either: p.either ? String(p.either).slice(0, 16) : "",
  options: Array.isArray(p.options) ? p.options.filter((o) => Array.isArray(o) && o.length === 2).map(([v, l]) => [String(v).slice(0, 24), String(l).slice(0, 24)]) : [],
});

/** 示例参数：清单里的 sample（给「填入示例」和模板预览用）。没给就退回各字段的 default */
const sampleOf = (m) => {
  const s = m && m.sample && typeof m.sample === "object" && !Array.isArray(m.sample) ? { ...m.sample } : {};
  for (const p of (m && m.props) || []) if (s[p.key] === undefined && p.default !== undefined) s[p.key] = p.default;
  return s;
};

/** 预览图的缓存版本：套件或模板源码一变就变，浏览器那边的长缓存自然失效 */
const srcVersion = (source) => createHash("sha1").update(buildEdit(source)).digest("hex").slice(0, 10);
const previewDir = (dataDir) => join(dataDir, "anim", "previews");
const safeId = (id) => /^[A-Za-z0-9_-]{1,40}$/.test(String(id || ""));

async function readSource(dataDir, meta) {
  if (!meta) return null;
  if (meta.group === "builtin") {
    try { return await readFile(join(BUILTIN_DIR, `${meta.id}.tsx`), "utf8"); } catch { return null; }
  }
  return (await readJson(join(customDir(dataDir), `${meta.id}.json`), {})).source || null;
}

/** 模板清单：内置的在前，自定义的在后。不含源码。preview 是缩略图地址（带版本号）。 */
export async function listTemplates(dataDir) {
  const out = [];
  const metas = [];
  for (const m of await readJson(MANIFEST, [])) {
    if (m && m.id) metas.push({ id: m.id, name: m.name, desc: m.desc || "", group: "builtin", props: (m.props || []).map(propRow), sample: sampleOf(m) });
  }
  let files = [];
  try { files = await readdir(customDir(dataDir)); } catch { /* 还没有自定义模板 */ }
  for (const f of files.sort()) {
    if (!f.endsWith(".json")) continue;
    const rec = await readJson(join(customDir(dataDir), f), null);
    if (rec && rec.id) metas.push({ id: rec.id, name: rec.name, desc: rec.desc || "", group: "custom", props: (rec.props || []).map(propRow), sample: sampleOf(rec), createdAt: rec.createdAt });
  }
  for (const t of metas) {
    const source = await readSource(dataDir, t);
    if (!source) continue;
    out.push({ ...t, preview: `/api/anim/templates/${encodeURIComponent(t.id)}/preview?v=${srcVersion(source)}` });
  }
  return out;
}

/** 取完整模板（含源码）。找不到返回 null。 */
export async function getTemplate(dataDir, id) {
  const meta = (await listTemplates(dataDir)).find((t) => t.id === id);
  return meta ? { ...meta, source: await readSource(dataDir, meta) } : null;
}

/** 源码能不能用：返回 { errors, warnings }，errors 非空就不该拿去渲染。 */
export function validateSource(source) {
  const src = String(source || "");
  const errors = [];
  const warnings = [];
  if (!src.trim()) errors.push("源码是空的。");
  if (src.length > MAX_SOURCE) errors.push(`源码超过 ${MAX_SOURCE} 字符。`);
  if (!/\bregisterRoot\s*\(/.test(src)) errors.push("缺 registerRoot(...)：raea 不知道要渲染哪个 Composition。");
  for (const m of src.matchAll(/\bfrom\s+["']([^"']+)["']/g)) {
    if (m[1] !== "raea" && m[1] !== "react" && !m[1].startsWith("raea/")) {
      errors.push(`不能 import "${m[1]}"：模板必须自包含，只能从 "raea" / "react" 引入。`);
    }
  }
  for (const m of src.matchAll(/\b(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)/g)) {
    if (KIT_NAMES.includes(m[1])) errors.push(`"${m[1]}" 是套件自带的名字，请换一个。`);
  }
  if (!/calculateMetadata=\{\s*kitMetadata\s*\}/.test(src)) {
    warnings.push("Composition 没有用 calculateMetadata={kitMetadata}：时长和尺寸不会跟随本幕。");
  }
  return { errors: [...new Set(errors)], warnings };
}

/** 内置模板入库（生成期）自检：每个都要过 validateSource */
export async function checkBuiltin() {
  const out = {};
  for (const t of await listTemplates("")) {
    if (t.group !== "builtin") continue;
    const tpl = await getTemplate("", t.id);
    out[t.id] = tpl ? validateSource(tpl.source) : { errors: ["缺源码文件"], warnings: [] };
  }
  return out;
}

/** 源码或参数不合格就不收。收下后旧预览图作废（文件名带版本号，顺手清掉旧版本） */
export async function saveTemplate(dataDir, input) {
  const { name, desc, props, sample, source } = input || {};
  const { errors, warnings } = validateSource(source);
  if (errors.length) throw fail(422, errors.join(" "), { detail: errors });
  const safeName = String(name || "未命名动画").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 24) || "未命名动画";
  const dir = customDir(dataDir);
  await mkdir(dir, { recursive: true });
  let target = input.id && /^c-[a-f0-9]{8}$/.test(input.id) ? input.id : null;
  if (target) {
    // 只允许覆盖自定义模板，且不能借保存撞上内置 id
    const old = await readJson(join(dir, `${target}.json`), null);
    if (!old) target = null;
  }
  const record = {
    id: target || `c-${randomUUID().replace(/-/g, "").slice(0, 8)}`,
    name: safeName,
    desc: String(desc || "").slice(0, 120),
    props: (Array.isArray(props) ? props : []).map(propRow),
    sample: sample && typeof sample === "object" && !Array.isArray(sample) ? { ...sample } : undefined,
    source: String(source),
    createdAt: new Date().toISOString(),
  };
  await writeFile(join(dir, `${record.id}.json`), JSON.stringify(record, null, 2), "utf8");
  if (target) await dropPreview(dataDir, target).catch(() => {});
  return { id: record.id, name: record.name, warnings };
}

export async function deleteTemplate(dataDir, id) {
  if (!/^c-[a-f0-9]{8}$/.test(id)) throw fail(400, "只能删除自定义模板。");
  const file = join(customDir(dataDir), `${id}.json`);
  try { await stat(file); } catch { throw fail(404, "模板不存在。"); }
  await rm(file, { force: true });
  await dropPreview(dataDir, id).catch(() => {});
  return true;
}

/** 套件 + 模板源码 = 可渲染的 edit.tsx */
export function buildEdit(source) {
  return `${buildPrelude()}\n${String(source).trim()}\n`;
}

// ---- 渲染 ----
// raea 一次只跑一个：串行排队（GPU 和引擎都不适合并发）
let chain = Promise.resolve();
let pending = 0;

function enqueue(job) {
  pending += 1;
  const run = chain.then(job, job).finally(() => { pending -= 1; });
  chain = run.catch(() => {});
  return run;
}

export const queueInfo = () => ({ pending });

/** 清掉两小时前的任务目录（渲染失败时留着现场，方便回看） */
async function pruneJobs() {
  let names = [];
  try { names = await readdir(JOBS_ROOT); } catch { return; }
  for (const n of names) {
    if (!/^j-[a-f0-9]{12}$/.test(n)) continue;
    try {
      const s = await stat(join(JOBS_ROOT, n));
      if (Date.now() - s.mtimeMs > 2 * 3600 * 1000) await rm(join(JOBS_ROOT, n), { recursive: true, force: true });
    } catch { /* 正在用的目录跳过 */ }
  }
}

async function removeDir(dir) {
  for (let i = 0; i < 5; i++) {
    try { await rm(dir, { recursive: true, force: true }); return; } catch { await new Promise((r) => setTimeout(r, 300)); }
  }
}

const clampInt = (v, lo, hi, fb) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fb;
};

/** 质检结论：按级别归类。安全区一类降为提示——动画嵌在工坊的轮播视窗里播，平台 UI 遮不到它。 */
function summarizeCheck(check) {
  if (!Array.isArray(check?.findings)) {
    return { passed: false, errors: 1, warns: 0, notes: 0, findings: [
      { level: "error", check: "report", says: "未取得有效质检报告，需复核", at: [] }
    ] };
  }
  const findings = (Array.isArray(check && check.findings) ? check.findings : []).map((f) => {
    const row = {
      level: f.level === "error" ? "error" : f.level === "warn" || f.level === "warning" ? "warn" : "note",
      check: f.check || "",
      says: String(f.says || "").slice(0, 400),
      at: Array.isArray(f.seconds) ? f.seconds.map((s) => Math.round(s * 10) / 10) : [],
    };
    if (row.check === "safe-area") row.level = "note";
    return row;
  });
  return {
    passed: !findings.some((f) => f.level === "error"),
    errors: findings.filter((f) => f.level === "error").length,
    warns: findings.filter((f) => f.level === "warn").length,
    notes: findings.filter((f) => f.level === "note").length,
    findings,
  };
}

const isEmptyValue = (v) => v == null || (typeof v === "string" && v.trim() === "") || (Array.isArray(v) && v.length === 0);

/**
 * props：模板默认值 ← 请求里的值。清单里没给默认值的字段也补上（文字补空串、数字补 null）——
 * 否则 raea 会拿 Composition 的 defaultProps（给作者单独预览用的示例文案）顶上。
 * 数字留空统一成 null：套件的 kitNum 把 null 当「没给」。
 */
function resolveProps(tpl, inputProps) {
  const props = {};
  for (const p of tpl ? tpl.props : []) {
    props[p.key] = p.default !== null && p.default !== undefined ? p.default : p.type === "number" ? null : "";
  }
  if (inputProps && typeof inputProps === "object" && !Array.isArray(inputProps)) Object.assign(props, inputProps);
  for (const p of tpl ? tpl.props : []) {
    if (p.type === "number" && isEmptyValue(props[p.key])) props[p.key] = null;
  }
  return props;
}

/** 必填项：required 的必须有值；同组 either 的至少一个有值。返回给人看的说明（空数组 = 没问题） */
function missingProps(tpl, props) {
  const missing = [];
  const groups = new Map();
  for (const p of tpl ? tpl.props : []) {
    if (p.required && isEmptyValue(props[p.key])) missing.push(p.label || p.key);
    if (!p.either) continue;
    if (!groups.has(p.either)) groups.set(p.either, { labels: [], hit: false });
    const g = groups.get(p.either);
    g.labels.push(p.label || p.key);
    if (!isEmptyValue(props[p.key])) g.hit = true;
  }
  for (const g of groups.values()) if (!g.hit) missing.push(`「${g.labels.join("」「")}」至少填一个`);
  return missing;
}

/** 数字栏填了东西但开头不是数字（比如 "abc"）：直接告诉调用方，别白跑一趟渲染出一张空卡 */
function badNumberProps(tpl, props) {
  const bad = [];
  for (const p of tpl ? tpl.props : []) {
    if (p.type !== "number" || isEmptyValue(props[p.key])) continue;
    // 容忍「73%」「12,345 万人」这类写法：开头是数字即可，后面的单位由模板自己摘
    if (!/^-?[\d,]+(?:\.\d+)?/.test(String(props[p.key]).trim())) bad.push(`「${p.label || p.key}」要填数字`);
  }
  return bad;
}

/** 建一个任务目录，写好 edit.tsx 和 props.json。用完 removeDir */
async function newJob(source, propsJson) {
  await pruneJobs();
  const dir = join(JOBS_ROOT, `j-${randomUUID().replace(/-/g, "").slice(0, 12)}`);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "edit.tsx"), buildEdit(source), "utf8");
  await writeFile(join(dir, "props.json"), JSON.stringify(propsJson), "utf8");
  return dir;
}

const fileExists = (f) => stat(f).then(() => true, () => false);

/**
 * 渲染一段代码动画并入素材库（type=slide）。
 * @param {{dataDir:string, assets:object, template?:string, source?:string, props?:object,
 *          seconds?:number, width?:number, height?:number, name?:string, signal?:AbortSignal}} input
 * @returns {Promise<{asset:object, check:object, ms:{total:number, frame:number|null}, size:{width:number,height:number,seconds:number}}>}
 */
/**
 * raea 输出的 mp4 在某些无头/服务器 Chromium 里解不出画面（DEMUXER_ERROR_NO_SUPPORTED_STREAMS），
 * 导致动画挂不上幕、退回内置示意图。统一转码成 webm（VP9+Opus）——浏览器兼容最稳。
 * 转码失败就退回原始 mp4，不阻断渲染。
 */
async function toBrowserFriendly(mp4Path, dir, signal) {
  const ffmpeg = findFfmpeg();
  if (!ffmpeg) return { bytes: await readFile(mp4Path), name: "mp4", mime: "video/mp4" };
  const outPath = join(dir, "out.webm");
  const args = ["-y", "-i", mp4Path, "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "32", "-c:a", "libopus", "-deadline", "realtime", "-cpu-used", "4", outPath];
  const ok = await new Promise((resolve) => {
    let child;
    try { child = spawn(ffmpeg, args, { windowsHide: true }); } catch { return resolve(false); }
    const onAbort = () => { try { child.kill(); } catch {} };
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
    child.on("error", () => resolve(false));
    child.on("close", (code) => { if (signal) signal.removeEventListener("abort", onAbort); resolve(code === 0); });
  });
  if (!ok) return { bytes: await readFile(mp4Path), name: "mp4", mime: "video/mp4" };
  const bytes = await readFile(outPath).catch(() => null);
  if (!bytes || bytes.length < 1024) return { bytes: await readFile(mp4Path), name: "mp4", mime: "video/mp4" };
  return { bytes, name: "webm", mime: "video/webm" };
}

export async function renderAnimation(input) {
  return enqueue(async () => {
    const { dataDir, assets } = input;
    const raea = await findRaea();
    if (!raea.exe) throw fail(503, raea.error, { code: "raea-missing" });

    let tpl = null;
    let source = input.source;
    if (input.template) {
      tpl = await getTemplate(dataDir, input.template);
      if (!tpl) throw fail(404, `模板不存在：${input.template}`);
      source = tpl.source;
    }
    const { errors, warnings } = validateSource(source);
    if (errors.length) throw fail(422, errors.join(" "), { detail: errors });

    const props = resolveProps(tpl, input.props);
    // 必填项在服务端再拦一次（界面会拦，但 AI / 接口调用方不一定）：缺了就不白跑一趟十几秒的渲染
    const missing = missingProps(tpl, props).concat(badNumberProps(tpl, props));
    if (missing.length) throw fail(422, `还没填：${missing.join("；")}`, { code: "missing-props", missing });
    const seconds = Math.min(MAX_SECONDS, Math.max(0.5, Number(input.seconds) || 5));
    const width = clampInt(input.width, 160, 3840, DEFAULT_SIZE.width);
    const height = clampInt(input.height, 90, 3840, DEFAULT_SIZE.height);
    if (JSON.stringify(props).length > 8000) throw fail(413, "动画参数过长。");

    const dir = await newJob(source, { ...props, seconds, width, height });
    try {
      const r = await runRaea(raea.exe, ["render", "edit.tsx", "--props", "props.json", "-o", "out.mp4", "--manifest", "out.render.json"], { cwd: dir, timeoutMs: RENDER_TIMEOUT_MS, signal: input.signal });
      const status = parseRenderStatus(r.stdout);
      if (r.timedOut || r.aborted) throw fail(504, r.aborted ? "渲染被取消。" : `渲染超过 ${Math.round(RENDER_TIMEOUT_MS / 1000)} 秒，已终止。`, { code: "timeout" });
      if (!status.ok) {
        if (!status.message) throw fail(500, "raea 没有给出结果。", { detail: String(r.stderr || "").slice(-1200) });
        throw fail(422, status.message, { component: status.component || undefined });
      }
      const mp4Path = join(dir, "out.mp4");
      const raw = await readFile(mp4Path).catch(() => null);
      if (!raw || raw.length < 1024) throw fail(500, "raea 报告渲染成功，但没有产出视频文件。", { detail: String(r.stdout).slice(-800) });

      // 转成浏览器兼容的 webm，避免无头/服务器 Chromium 解不出 mp4 导致动画挂不上幕
      const friendly = await toBrowserFriendly(mp4Path, dir, input.signal);
      const bytes = friendly.bytes;
      const check = summarizeCheck(await readJson(join(dir, "out.check.json"), null));
      const baseName = String(input.name || `${tpl ? tpl.name : "代码动画"}`).replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").replace(/\.(mp4|webm)$/i, "").slice(0, 90);
      const asset = await assets.add({
        type: "slide",
        name: `${baseName}.${friendly.name}`,
        bytes,
        mime: friendly.mime,
        source: "raea",
        tags: ["code-anim"].concat(tpl ? [tpl.id] : []),
        meta: { anim: { template: tpl ? tpl.id : null, templateName: tpl ? tpl.name : null, props, seconds, width, height, check: { passed: check.passed, errors: check.errors, warns: check.warns } } },
      });
      if (check.errors || check.warns) await pruneJobs(); else await removeDir(dir);
      return { asset, check, warnings, ms: { total: r.ms, frame: status.msPerFrame }, size: { width, height, seconds } };
    } catch (e) {
      if (!(e && e.status >= 400)) await removeDir(dir).catch(() => {});
      throw e;
    }
  });
}

/** 清掉某个模板的旧预览图（keepVersion 那一版留着） */
async function dropPreview(dataDir, id, keepVersion) {
  const dir = previewDir(dataDir);
  let files = [];
  try { files = await readdir(dir); } catch { return; }
  for (const f of files) {
    if (f.startsWith(`${id}-`) && f.endsWith(".png") && f !== `${id}-${keepVersion}.png`) await rm(join(dir, f), { force: true });
  }
}

/**
 * 模板缩略图：用示例参数渲一帧定格。按「id-版本号」缓存在数据目录，同一版本只渲一次。
 * @returns {Promise<{file:string, version:string}>}
 */
export async function templatePreview(dataDir, id, signal) {
  const tpl = await getTemplate(dataDir, id);
  if (!tpl) throw fail(404, "模板不存在。");
  const version = srcVersion(tpl.source);
  const file = join(previewDir(dataDir), `${tpl.id}-${version}.png`);
  if (await fileExists(file)) return { file, version };

  return enqueue(async () => {
    if (await fileExists(file)) return { file, version };
    const raea = await findRaea();
    if (!raea.exe) throw fail(503, raea.error, { code: "raea-missing" });
    const job = await newJob(tpl.source, { ...resolveProps(tpl, tpl.sample), seconds: PREVIEW_SECONDS, width: DEFAULT_SIZE.width, height: DEFAULT_SIZE.height });
    try {
      const at = Math.round(PREVIEW_SECONDS * FPS * PREVIEW_AT);
      const r = await runRaea(raea.exe, ["render", "edit.tsx", "--props", "props.json", "--at", String(at), "-o", "stills"], { cwd: job, timeoutMs: RENDER_TIMEOUT_MS, signal });
      const status = parseRenderStatus(r.stdout);
      if (r.timedOut || r.aborted) throw fail(504, r.aborted ? "预览被取消。" : "渲染预览超时。", { code: "timeout" });
      if (!status.ok) throw fail(422, status.message || "raea 没有给出结果。", { component: status.component || undefined });
      let png = null;
      for (const f of (await readdir(join(job, "stills")).catch(() => [])).sort()) {
        if (/\.png$/i.test(f)) { png = await readFile(join(job, "stills", f)); break; }
      }
      if (!png) throw fail(500, "raea 没有产出预览图。", { detail: String(r.stdout).slice(-600) });
      await mkdir(previewDir(dataDir), { recursive: true });
      await writeFile(file, png);
      await dropPreview(dataDir, tpl.id, version);
      return { file, version };
    } finally {
      await removeDir(job).catch(() => {});
    }
  });
}

/** 服务启动后在后台把内置模板的缩略图先渲出来（每张十几秒，串行约一分钟），用户打开面板时基本已就绪 */
export function prewarmPreviews(dataDir) {
  const task = (async () => {
    for (const t of await listTemplates(dataDir)) {
      if (t.group !== "builtin") continue;
      try { await templatePreview(dataDir, t.id); } catch (e) {
        if (e && e.status !== 503) console.error("[anim] 模板预览失败", t.id, (e && e.message) || e);
      }
    }
  })();
  task.catch(() => {});
  return task;
}
