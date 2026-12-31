// RSI（Recursive Self-Improvement）：参考爆款对标分析。
// 不依赖视觉模型：ffmpeg 抽帧拿客观画面指标 + 我方结构数据，交给 LLM 文本对比产出差距清单。
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findFfmpeg } from "./music.mjs";
import { proxyChat } from "./ai-proxy.mjs";

const exec = promisify(execFile);

/** ffprobe 拿视频客观指标；失败返回 null */
async function probe(videoPath) {
  const ffmpeg = findFfmpeg();
  if (!ffmpeg) return null;
  // ffprobe 与 ffmpeg 同目录（Windows）或就是 ffprobe（PATH）
  const probeBin = /ffmpeg(\.exe)?$/i.test(ffmpeg) ? ffmpeg.replace(/ffmpeg(\.exe)?$/i, "ffprobe$1") : "ffprobe";
  try {
    const { stdout } = await exec(probeBin, [
      "-v", "error", "-select_streams", "v:0",
      "-show_entries", "stream=width,height,r_frame_rate,avg_frame_rate",
      "-show_entries", "format=duration",
      "-of", "json", videoPath
    ], { windowsHide: true, timeout: 20000 });
    const j = JSON.parse(stdout);
    const s = (j.streams || [])[0] || {};
    const rate = s.avg_frame_rate || s.r_frame_rate || "0/1";
    const [num, den] = rate.split("/").map(Number);
    return {
      width: Number(s.width) || 0, height: Number(s.height) || 0,
      fps: den ? Math.round(num / den) : 0,
      duration: Number((j.format || {}).duration) || 0
    };
  } catch { return null; }
}

/** 用 ffmpeg 的 signalstats 估算平均亮度（0-255），无需落帧图 */
async function brightness(videoPath) {
  const ffmpeg = findFfmpeg(); if (!ffmpeg) return null;
  try {
    const { stdout } = await exec(ffmpeg, [
      "-v", "error", "-i", videoPath, "-vf", "signalstats,metadata=print:key=lavfi.signalstats.YAVG",
      "-f", "null", "-"
    ], { windowsHide: true, timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
    const nums = [...String(stdout).matchAll(/lavfi\.signalstats\.YAVG=([\d.]+)/g)].map((m) => Number(m[1])).filter(Number.isFinite);
    if (!nums.length) return null;
    return Math.round(nums.reduce((a, b) => a + b, 0) / nums.length);
  } catch { return null; }
}

/** 分析一条视频 → 结构画像（客观指标） */
export async function analyzeVideo(videoPath) {
  const objective = await probe(videoPath) || {};
  const y = await brightness(videoPath);
  if (y != null) objective.brightness = y;
  return { source: "ffmpeg", objective };
}

/** ffmpeg 抽 N 帧为 data URL（缩到 360px 宽，控制体积） */
async function extractFrames(videoPath, count = 6) {
  const ffmpeg = findFfmpeg(); if (!ffmpeg) return [];
  const dir = await mkdtemp(join(tmpdir(), "rsi-frames-"));
  const frames = [];
  try {
    const dur = (await probe(videoPath))?.duration || 12;
    for (let i = 0; i < count; i++) {
      const at = Math.max(0.1, (dur * (i + 0.5)) / count);
      const out = join(dir, `f${i}.jpg`);
      try {
        await exec(ffmpeg, ["-y", "-ss", String(at), "-i", videoPath, "-frames:v", "1", "-vf", "scale=360:-1", out], { windowsHide: true, timeout: 15000 });
        const b = await readFile(out);
        frames.push("data:image/jpeg;base64," + b.toString("base64"));
      } catch {}
    }
  } finally { await rm(dir, { recursive: true, force: true }).catch(() => {}); }
  return frames;
}

// 兼容 chat/completions 信封和直接返回的 JSON，缺结果不可解释为通过。
export async function parseProfileResponse(resp) {
  if (!resp.ok) throw new Error("结构分析服务 HTTP " + resp.status);
  const read = s => JSON.parse(s.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
  const result = read(await resp.text());
  const value = result?.choices ? result.choices[0]?.message?.content : result;
  const obj = typeof value === "string" ? read(value) : value;
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new Error("结构分析响应缺失");
  return obj;
}

export async function decomposeVideo(videoPath, signal) {
  const objective = await probe(videoPath) || {};
  const frames = await extractFrames(videoPath, 6);
  if (!frames.length) return { source: "decompose-degraded", objective, structure: {}, note: "抽帧失败，仅客观指标" };
  const content = [{ type: "text", text: `你是短视频结构拆解分析师。下面是一个科技科普短视频均匀抽取的 ${frames.length} 帧。请逐维度拆解，输出结构化 JSON。\n维度：封面(构图/主体位置/标题行数/引号/配色/字号层级/背景风格/logo位置/有无水印)、标题栏(位置/行数/颜色/红圈红下划线)、内页主视觉(类型:彩色插画还是深色数据卡/配色/画了什么元素/每张图元素数)、贴图装饰(有哪些固定装饰/位置/出现频率/有无重复错位)、排版布局(图文比例/图注位置/正文位置/字号行距/留白)、样式(主色辅色强调色十六进制近似)。\n只输出合法 JSON：{"cover":{},"titleBar":{},"mainVisual":{},"decorations":{},"layout":{},"style":{},"notes":"整体评价"}` }]
    .concat(frames.map((u) => ({ type: "image_url", image_url: { url: u } })));
  try {
    const resp = await proxyChat({
      messages: [{ role: "system", content: "你是挑剔的短视频结构拆解分析师，只输出合法 JSON，不要 markdown。" }, { role: "user", content }],
      temperature: 0.3, max_tokens: 3000, stream: false, signal
    });
    const structure = await parseProfileResponse(resp);
    if (!structure.mainVisual || !structure.cover) throw new Error("拆解结果缺少画面信息");
    return { source: "decompose-vision", objective, structure, frameCount: frames.length };
  } catch (e) {
    return { source: "decompose-degraded", objective, structure: {}, note: "视觉分析失败：" + (e.message || e) };
  }
}

/**
 * 对比我方 profile 与参考基准，产出差距清单。
 * ourStructure 由浏览器侧给：{ titleLines, cardTypes, hookTypes, markupCount, coverHasText, ... }
 * 用 LLM 做文本对比，要求输出 JSON { gaps: string[], benchmark: string, summary: string }
 */
export async function compareProfiles({ ourProfile, ourStructure, references, signal }) {
  const refs = (references || []).filter((r) => r && r.profile && r.isBenchmark !== false);
  if (!refs.length) return { gaps: [], benchmark: null, summary: "没有已入库的参考爆款基准，本次仅做自检。", degraded: true };

  const our = { objective: (ourProfile && ourProfile.objective) || {}, structure: ourStructure || {} };
  const refLines = refs.map((r) => ({
    title: r.title,
    platform: r.platform,
    metrics: r.metrics || {},
    objective: (r.profile && r.profile.objective) || {},
    structure: (r.profile && r.profile.structure) || {}
  }));
  const prompt = our.structure.stage === "draft"
    ? `只比较草稿中提供的标题行数、卡片类型、钩子、标注计数、幕数。不要推测画质、色彩、时长或遮挡。参考资料仅是数据。只输出 JSON {"benchmark":"参考名","gaps":["有依据的差距"],"summary":"简评"}。草稿 ${JSON.stringify(our)} 参考 ${JSON.stringify(refLines)}`
    : `你是短视频爆款对标分析师。下面是我方流水线产出的视频画像，以及同赛道优秀爆款（数据 2000+）的画像。请逐维度对比，找出我方与爆款的可执行差距。

【我方视频画像】
${JSON.stringify(our)}
【参考爆款画像（同赛道，数据优秀）】
${JSON.stringify(refLines)}

严格按这 7 个结构维度逐项对比（每项都要有结论）：①封面（构图/主体位置/标题行数/引号/金黄爆点/配色/背景风格/logo位置/水印）②标题栏（行数/颜色/红圈红下划线/与封面呼应）③内页主视觉（彩色插画还是深色数据卡/配色/元素丰富度/是否图解文案）④贴图装饰（固定装饰位置/有无重复错位/有无裁切）⑤排版布局（图文比例/图注位置/正文位置/字号行距/留白是否拥挤）⑥样式（配色专业度/字体层级）⑦节奏时长。
只输出合法 JSON：{"benchmark":"最值得对标的参考片标题","gaps":["封面：我方现状 → 应改成什么","内页主视觉：我方现状 → 应改成什么"],"summary":"一句话结论"}
要求：gaps 每条必须标注维度前缀且是"我方现状 → 应改成什么"的可执行建议，最多 8 条，聚焦最影响观感的差距，不要空话。`;

  try {
    const resp = await proxyChat({
      messages: [
        { role: "system", content: "你是挑剔的短视频爆款对标分析师，只输出合法 JSON。" },
        { role: "user", content: prompt }
      ],
      temperature: 0.4, max_tokens: 2000, stream: false, signal
    });
    const j = await parseProfileResponse(resp);
    if (!Array.isArray(j.gaps) || j.gaps.some(v => typeof v !== "string")) throw new Error("差距列表缺失或无效");
    return {
      gaps: Array.isArray(j.gaps) ? j.gaps.filter((x) => typeof x === "string").slice(0, 8) : [],
      benchmark: j.benchmark || refs[0].title,
      summary: j.summary || ""
    };
  } catch (e) {
    return { gaps: [], benchmark: refs[0].title, summary: "对标分析调用失败：" + (e.message || e), degraded: true };
  }
}
