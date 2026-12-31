// AI 代理：所有大模型调用统一走这里，API key 只从服务端环境变量读，前端永不接触。
// 环境变量：
//   RAIBBIT_AI_KEY      xAI/OpenAI 兼容 API key（必填，否则 configured=false）
//   RAIBBIT_AI_BASE     Base URL，默认 https://api.x.ai/v1
//   RAIBBIT_AI_MODEL    文本模型，默认 grok-4.20-0309-non-reasoning
//   RAIBBIT_AI_IMG_MODEL 生图模型，默认 grok-imagine-image-2.0
import { Readable } from "node:stream";

const BASE = (process.env.RAIBBIT_AI_BASE || "https://api.x.ai/v1").replace(/\/+$/, "");
const KEY = process.env.RAIBBIT_AI_KEY || "";
const MODEL = process.env.RAIBBIT_AI_MODEL || "grok-4.20-0309-non-reasoning";
const IMG_MODEL = process.env.RAIBBIT_AI_IMG_MODEL || "grok-imagine-image-2.0";

const isXai = () => !isMinimax() && (/(^|[./])x\.ai([/:]|$)/i.test(BASE) || /grok/i.test(MODEL) || /grok/i.test(IMG_MODEL));
const isMinimax = () => /minimax/i.test(BASE) || /minimax/i.test(MODEL) || /minimax/i.test(IMG_MODEL);

// 选了 MiniMax 时：浏览器 localStorage 里可能还留着旧供应商的模型名（grok-* / gpt-* / deepseek-chat），
// 一律回落到服务端配置的模型；MiniMax 自家模型名(s) 原样放行。
const pickChatModel = (m) => {
  const s = String(m || "").trim();
  if (!s) return MODEL;
  // MiniMax 线路：线上统一用服务端配置的快速模型（DeepSeek-Flash）。
  // 浏览器缓存里的旧模型名（grok-* / gpt-* / MiniMax-M4 等慢推理模型）一律回落到 MODEL，避免思考耗尽 token 或超时。
  if (isMinimax()) return s === MODEL || /^deepseek-flash$/i.test(s) ? s : MODEL;
  return s;
};
const pickImageModel = (m) => {
  const s = String(m || "").trim();
  if (!s) return IMG_MODEL;
  if (isMinimax()) return /^minimax-/i.test(s) ? s : IMG_MODEL;
  return s;
};
// MiniMax 尺寸：优先显式 size；只有 xAI 风格的 aspect_ratio/resolution 时换算成宽高
const MINIMAX_RATIO_SIZE = { "9:16": "1024x1792", "2:3": "1024x1536", "3:2": "1536x1024", "16:9": "1792x1024", "1:1": "1024x1024" };
function pickImageSize(body) {
  if (body.size) return body.size;
  if (isMinimax()) {
    if (body.resolution === "2k" && body.aspect_ratio === "9:16") return "1080x1920";
    const s = body.aspect_ratio && MINIMAX_RATIO_SIZE[body.aspect_ratio];
    if (s) return s;
  }
  return "1024x1024";
}

export function aiStatus() {
  return {
    configured: Boolean(KEY),
    provider: isXai() ? "xai" : isMinimax() ? "minimax" : "openai-compatible",
    base: BASE,
    model: MODEL,
    imgModel: IMG_MODEL,
    browserFallback: false,
    browserKey: "",
    browserModel: MODEL,
    browserImgModel: IMG_MODEL
  };
}

function join(path) {
  return path.startsWith("http") ? path : BASE + (path.startsWith("/") ? path : "/" + path);
}

function jsonHeaders(extra) {
  return Object.assign({ "content-type": "application/json", "authorization": `Bearer ${KEY}` }, extra || {});
}

const SIZE_MAP = {
  "1024x1536": { aspect_ratio: "2:3", resolution: "1k" },
  "1024x1792": { aspect_ratio: "9:16", resolution: "1k" },
  "1080x1920": { aspect_ratio: "9:16", resolution: "2k" },
  "1024x1024": { aspect_ratio: "1:1", resolution: "1k" }
};
const sizeSpec = (size) => SIZE_MAP[size] || { aspect_ratio: "9:16", resolution: "1k" };

/** chat/completions：SSE 流式原样透传（Response 交给路由 pipe） */
export async function proxyChat(body) {
  if (!KEY) throw Object.assign(new Error("服务器未配置 AI key（RAIBBIT_AI_KEY）"), { status: 503 });
  const payload = {
    model: pickChatModel(body.model),
    messages: body.messages || []
  };
  for (const k of ["temperature", "max_tokens", "top_p", "stream", "tools", "tool_choice", "response_format", "reasoning_effort"]) {
    if (body[k] !== undefined) payload[k] = body[k];
  }
  // MiniMax 线路的 DeepSeek-Flash 默认关闭深度思考：长提示词下思考会耗尽 max_tokens（finish=length），正文为空
  if (isMinimax() && /^deepseek-flash$/i.test(payload.model) && payload.reasoning_effort === undefined) {
    payload.reasoning_effort = "none";
  }
  // MiniMax-M4 必须推理：默认用 minimal 深度（仍会输出完整思考过程），并保证 max_tokens 足够容纳思考 + 正文
  if (isMinimax() && /^minimax-m4/i.test(payload.model)) {
    if (payload.reasoning_effort === undefined) payload.reasoning_effort = "minimal";
    if (!payload.max_tokens || Number(payload.max_tokens) < 16384) payload.max_tokens = 16384;
  }
  return fetch(join("/chat/completions"), {
    method: "POST",
    headers: jsonHeaders({ accept: body.stream ? "text/event-stream, application/json" : "application/json" }),
    body: JSON.stringify(payload),
    signal: body.signal
  });
}

/** images/generations 或 images/edits（含参考图） */
export async function proxyImage(body) {
  if (!KEY) throw Object.assign(new Error("服务器未配置 AI key（RAIBBIT_AI_KEY）"), { status: 503 });
  const model = pickImageModel(body.model);
  const extra = (() => { try { return body.extra ? JSON.parse(body.extra) : {}; } catch { return {}; } })();
  const edits = Boolean(body.edits && body.image);

  if (isMinimax() && /^MiniMax-H3-Image(?:-Highspeed)?$/i.test(model)) {
    const payload = { model, prompt: String(body.prompt || ""), n: 1, size: pickImageSize(body),
      response_format: "b64_json", output_format: "png", stream: false };
    if (edits) {
      if (!/^data:image\/(png|jpeg|webp);base64,/i.test(body.image)) throw Object.assign(new Error("请上传本地参考图"), { status: 400 });
      payload.images = [{ image_url: body.image }];
    }
    return fetch(join(edits ? "/images/edits" : "/images/generations"), {
      method: "POST", headers: jsonHeaders(), body: JSON.stringify(payload), signal: body.signal, redirect: "error"
    });
  }

  if (edits && isXai()) {
    // xAI 图生图：JSON image.url = data URI
    const spec = sizeSpec(body.size);
    const payload = Object.assign({
      model, prompt: String(body.prompt || ""), n: 1,
      image: { url: body.image },
      aspect_ratio: body.aspect_ratio || spec.aspect_ratio,
      resolution: body.resolution || spec.resolution,
      response_format: body.response_format || "b64_json"
    }, extra);
    return fetch(join("/images/edits"), { method: "POST", headers: jsonHeaders(), body: JSON.stringify(payload), signal: body.signal });
  }

  if (edits) {
    // OpenAI 兼容 multipart 图生图
    const fd = new FormData();
    const buf = Buffer.from(String(body.image || "").replace(/^data:[^;]+;base64,/, ""), "base64");
    fd.append("image", new Blob([buf], { type: "image/png" }), "reference.png");
    fd.append("prompt", String(body.prompt || ""));
    fd.append("model", model);
    fd.append("n", "1");
    fd.append("size", pickImageSize(body));
    if (isMinimax()) fd.append("response_format", body.response_format || "b64_json");
    return fetch(join("/images/edits"), { method: "POST", headers: { authorization: `Bearer ${KEY}` }, body: fd, signal: body.signal });
  }

  // 文生图
  const payload = { model, prompt: String(body.prompt || ""), n: 1 };
  if (isXai()) {
    const spec = sizeSpec(body.size);
    Object.assign(payload, {
      aspect_ratio: body.aspect_ratio || spec.aspect_ratio,
      resolution: body.resolution || spec.resolution,
      response_format: body.response_format || "b64_json"
    });
  } else {
    payload.size = pickImageSize(body);
    if (isMinimax()) payload.response_format = body.response_format || "b64_json";
  }
  Object.assign(payload, extra);
  return fetch(join("/images/generations"), { method: "POST", headers: jsonHeaders(), body: JSON.stringify(payload), signal: body.signal });
}

/** 把上游 Response 原样透传给客户端（保留 status 与 content-type，SSE 走 stream） */
export async function pipeUpstream(res, upstream) {
  const ct = upstream.headers.get("content-type") || "application/json";
  res.writeHead(upstream.status, { "content-type": ct, "cache-control": "no-store" });
  if (upstream.body) {
    await new Promise((resolve, reject) => {
      Readable.fromWeb(upstream.body).on("error", reject).pipe(res, { end: true });
      res.on("finish", resolve);
    });
  } else {
    res.end();
  }
}
