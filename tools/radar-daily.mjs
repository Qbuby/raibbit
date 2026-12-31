#!/usr/bin/env node
/**
 * 雷达每日更新：抓真实 RSS 爆料 → 赛道硬相关过滤 → 去重 → xAI 拆中文角度 → 发布成任务。
 *
 * 设计铁律（来自项目约定）：
 *   - 只用真实爆料，绝不编造标题/摘要/数据。xAI 只做「翻译 + 拆角度」，不发明事实。
 *   - 幂等：同一条爆料（按 URL 规范化 / 标题相似度）只发布一次，靠 tipId + createFromTip 去重。
 *   - 限量：每天最多发布 MAX_TIPS 条，避免任务大厅暴涨。
 *   - 可回滚：发布前备份 tasks/index.json。
 *
 * 用法：
 *   node tools/radar-daily.mjs --dry-run     # 只抓取+过滤+去重，打印将发布什么，不调用 xAI、不写库
 *   node tools/radar-daily.mjs               # 真实运行（需 RAIBBIT_AI_KEY 环境变量）
 *
 * 环境变量：
 *   RAIBBIT_AI_KEY       xAI key（线上从 /etc/raibbit.env 注入）
 *   RAIBBIT_AI_BASE      默认 https://api.x.ai/v1
 *   RAIBBIT_AI_MODEL     默认 grok-4.20-0309-non-reasoning
 *   RADAR_MAX_TIPS       每条最多爆料数，默认 8
 *   RADAR_DAYS           抓最近几天，默认 2
 *   RADAR_LOG            日志文件，默认 server/data/radar-daily.log
 *
 * 依赖：Node 22 内置 fetch（无第三方依赖）。RSS 走 rss2json 公开代理（服务端直连多数 RSS 站会被墙/超时）。
 */
import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { createHash } from "node:crypto";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const TASKS_FILE = join(ROOT, "server", "data", "tasks", "index.json");
const LOG_FILE = process.env.RADAR_LOG || join(ROOT, "server", "data", "radar-daily.log");
const STATE_FILE = join(ROOT, "server", "data", "radar-daily.state.json");
const MAX_TIPS = Math.max(1, Number(process.env.RADAR_MAX_TIPS) || 8);
const DAYS = Math.max(1, Number(process.env.RADAR_DAYS) || 2);
/** 近 DAYS 天的新料不够补满时，放宽到这个天数兜底——保证「每天新增」不会因为某天新闻源更新少而断档 */
const MAX_DAYS = Math.max(DAYS, Number(process.env.RADAR_MAX_DAYS) || 14);
/** 当日额度：同一天最多发布这么多条爆料（默认 16）。手动运行和定时任务共用额度，定时任务不会被手动运行挡住 */
const DAILY_CAP = Math.max(MAX_TIPS, Number(process.env.RADAR_DAILY_CAP) || 16);
const DRY = process.argv.includes("--dry-run");
const BASE = (process.env.RAIBBIT_AI_BASE || "https://api.x.ai/v1").replace(/\/+$/, "");
const KEY = process.env.RAIBBIT_AI_KEY || "";
const MODEL = process.env.RAIBBIT_AI_MODEL || "grok-4.20-0309-non-reasoning";

// ---------- 日志 ----------
const lines = [];
function log(...a) {
  const s = `[${new Date().toISOString()}] ${a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")}`;
  lines.push(s);
  console.log(s);
}
async function flushLog() {
  try {
    await mkdir(dirname(LOG_FILE), { recursive: true });
    await writeFile(LOG_FILE, lines.join("\n") + "\n", "utf8");
  } catch (e) {
    console.error("写日志失败:", e.message);
  }
}

// ---------- RSS 源（复用雷达前端同一批公开源）----------
// Google News 关键词订阅：精准抓 BCI 企业新闻（服务器端直连 XML，不走 rss2json）
const GNEWS_QUERIES = [
  { q: 'Neuralink OR "brain computer interface" OR "brain implant"', tag: "BCI企业" },
  { q: '"brain computer interface" company funding OR FDA OR trial', tag: "BCI产业" },
  { q: '脑机接口 公司 OR 融资 OR 植入', tag: "BCI中国", hl: "zh-CN", gl: "CN", ceid: "CN:zh-Hans" },
];

const FEEDS = [
  { id: "stat", name: "STAT News", url: "https://www.statnews.com/feed/" },
  { id: "tc", name: "TechCrunch Biotech", url: "https://techcrunch.com/category/biotech-health/feed/" },
  { id: "mitnews", name: "MIT News Bio", url: "https://news.mit.edu/rss/topic/biotechnology" },
  { id: "natnews", name: "Nature News", url: "https://www.nature.com/nature.rss" },
  { id: "wired", name: "WIRED Science", url: "https://www.wired.com/feed/category/science/latest/rss" },
  { id: "mittr", name: "MIT 科技评论", url: "https://www.technologyreview.com/feed/" },
  { id: "ars", name: "Ars Technica", url: "https://feeds.arstechnica.com/arstechnica/science" },
  { id: "fierce", name: "FierceBiotech", url: "https://www.fiercebiotech.com/rss/xml" },
  { id: "scientist", name: "The Scientist", url: "https://www.the-scientist.com/feed" },
  { id: "longevity", name: "Longevity", url: "https://longevity.technology/feed/" },
  { id: "neuro", name: "Neuroscience News", url: "https://neurosciencenews.com/feed/" },                       // BCI 主力
  { id: "sd_brain", name: "ScienceDaily 脑科学", url: "https://www.sciencedaily.com/rss/mind_brain/neuroscience.xml" }, // BCI 主力
  { id: "sd_mind", name: "ScienceDaily 心理健康", url: "https://www.sciencedaily.com/rss/mind_brain/mental_health.xml" }, // BCI 扩充
  { id: "natbrain", name: "Nature 脑科学", url: "https://www.nature.com/subjects/brain/news-and-commentary.rss" },     // BCI 扩充
  { id: "natneuro", name: "Nature 神经科学", url: "https://www.nature.com/subjects/neuroscience/news-and-commentary.rss" }, // BCI 扩充
  { id: "sd_behavior", name: "ScienceDaily 行为科学", url: "https://www.sciencedaily.com/rss/mind_brain/behavior.xml" },   // BCI 扩充
  { id: "natcogn", name: "Nature 认知神经", url: "https://www.nature.com/subjects/cognitive-neuroscience/news-and-commentary.rss" }, // BCI 扩充
  { id: "natneurodis", name: "Nature 神经疾病", url: "https://www.nature.com/subjects/neurological-disorders/news-and-commentary.rss" }, // BCI 扩充
  { id: "natcircuit", name: "Nature 神经环路", url: "https://www.nature.com/subjects/neural-circuit/news-and-commentary.rss" },       // BCI 扩充
  { id: "natimaging", name: "Nature 脑成像", url: "https://www.nature.com/subjects/brain-imaging/news-and-commentary.rss" },         // BCI 扩充
  { id: "ieee_bio", name: "IEEE 生物医学", url: "https://spectrum.ieee.org/feeds/topic/biomedical.rss" },             // BCI 扩充
  { id: "geneng", name: "GEN 基因工程", url: "https://www.genengnews.com/feed/" },                                   // 生命科学扩充
  // ---- BCI 企业动态专用源（科技/商业媒体；corp=1 表示这是企业新闻源，按 BCI 关键词单独捞）----
  { id: "tc_bio", name: "TechCrunch Biotech", url: "https://techcrunch.com/category/biotech-health/feed/", corp: 1 },
  { id: "stat_bio", name: "STAT Biotech", url: "https://www.statnews.com/category/biotech/feed/", corp: 1 },
  { id: "fierce_bio", name: "Fierce Biotech", url: "https://www.fiercebiotech.com/rss/xml", corp: 1 },
  { id: "endpts", name: "Endpoints News", url: "https://endpts.com/feed/", corp: 1 },
  { id: "ieee_bio2", name: "IEEE 生物医学", url: "https://spectrum.ieee.org/feeds/topic/biomedical.rss", corp: 1 },
  { id: "ars_sci", name: "Ars Technica", url: "https://feeds.arstechnica.com/arstechnica/science", corp: 1 },
  { id: "wired_sci2", name: "WIRED Science", url: "https://www.wired.com/feed/category/science/latest/rss", corp: 1 },
  { id: "geneng2", name: "GEN", url: "https://www.genengnews.com/feed/", corp: 1 },
  { id: "mittr2", name: "MIT 科技评论", url: "https://www.technologyreview.com/feed/", corp: 1 },
  { id: "sd_bio", name: "ScienceDaily 生物前沿", url: "https://www.sciencedaily.com/rss/health_medicine/biotechnology.xml" },
];

// ---------- 赛道硬相关过滤（与雷达前端一致，防抓来无关爆料）----------
const BCI_REL = /\b(brain[- ]computer|bci|neuralink|synchron|precision neuro|cortical labs|neural code|brain implant|brain surgery|brainwaves?|mind[- ]reading|robotic arm|paralysis|paralyzed|spinal cord|als|inner speech|retinal implant|neuromodulation|biocomputer|organoid|neural|neuro|brain|cortex|stroke|epilepsy|dementia|alzheimer|parkinson|depression|schizophrenia|autism|memory|sleep|cognitive|consciousness|telepathy|electrode|implant|dopamine|behavio\w*|psychiatr\w*|anxiety|concussion|migraine|sensory|synapse|dendrite|axon|glia|myelin|hippocampus|amygdala|prefrontal|neurodegener\w*|neuroinflamm\w*|neuroplastic\w*|nerve|neurons?)\b|(脑机|脑控|神经|脑|帕金森|阿尔茨海默|痴呆|癫痫|抑郁|失眠|记忆|意识|脊髓|多巴胺|突触|神经元|认知|行为|精神)/i;
const BIO_REL = /\b(ai drug|ai[- ]designed|ai[- ]powered.*(drug|cancer|medical|health|biotech)|drug discovery|alphafold|mrna|car[- ]?t|crispr|gene[- ]?edit|pig kidney|xenotransplant|artificial womb|embryo|de[- ]extinction|dire wolf|wegovy|ozempic|semaglutide|glp[- ]?1|obesity drug|longevity|anti[- ]aging|cancer|tumor|alzheimer|parkinson|surgical robot|clinical trial|fda approv|biotech|pharma|rna editing|organoid|menopause)\b|(AI制药|抗癌|抗衰|长寿|基因编辑|胚胎|人造子宫|靶向药|司美格鲁肽|减肥药|阿尔茨海默|手术机器人|细胞治疗|生命科学)/i;
const HARD_NOISE = /\b(opinion:|ancient elephant|mammoth fossil|european dog breeds|global warming|cuban science|supreme court|first amendment|democrats|republicans|interview tips|resume advice)\b/i;
const B2B_NOISE = /\b(cdmo|cro\b|contract development|nda database|payer|payers|reimbursement|appoints|named ceo|board of directors|quarterly results|financial results|earnings|phase 1b|phase 2a|first patient dosed|dosed first patient|breakthrough designation|telehealth|expands into)\b/i;

function onTopic(text) {
  const s = String(text || "");
  if (HARD_NOISE.test(s)) return false;
  return BCI_REL.test(s) || BIO_REL.test(s);
}
/** 方向：脑机接口(bci) 优先，生命科学(life) 兜底 */
// 脑机接口「企业/产品」硬关键词：公司名 + 植入物/设备/脑机产品；泛生物医药融资不算
const BCI_COMPANY_RE = /(neuralink|synchron|precision neuro|cortical labs|blackrock|paradromics|neurode|science corp|motif neuro|brain[- ]computer|bci|brain implant|neural implant|cochlear implant|bionic|brain chip|neural chip|EEG electrode|brain surgery|brain tech|neurotech|robotic arm|paralysis|spinal cord)|(脑机|脑植入|神经植入|人工耳蜗|仿生)/i;
function topicOf(text, corp) {
  const s = String(text || "");
  if (corp) return BCI_COMPANY_RE.test(s) ? "bci" : (BIO_REL.test(s) ? "life" : "life");  // 企业源：必须真·BCI 企业词才算 BCI
  return BCI_REL.test(s) ? "bci" : (BIO_REL.test(s) ? "life" : "life");
}

// ---------- 抓 RSS（rss2json 代理）----------
async function fetchJsonTimeout(url, ms = 9000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { "user-agent": "RaibbitRadar/1.0" } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

async function fetchFeed(feed) {
  const api = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(feed.url)}&count=50`;
  try {
    const d = await fetchJsonTimeout(api);
    if (d.status !== "ok" || !Array.isArray(d.items)) throw new Error("rss2json status=" + d.status);
    return d.items.map((it) => ({
      sourceName: feed.name,
      sourceId: feed.id,
      corp: feed.corp ? 1 : 0,
      title: String(it.title || "").trim(),
      url: String(it.link || "").trim(),
      summary: String(it.description || it.content || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 1200),
      date: String(it.pubDate || it.pubDate || "").slice(0, 10),
    })).filter((x) => x.title && x.url);
  } catch (e) {
    log("抓取失败", feed.id, e.message);
    return [];
  }
}

/** 直连 Google News RSS 并解析 XML（服务器网络可用；本机不可用）。返回统一条目格式。 */
async function fetchGNews(gq) {
  const params = new URLSearchParams({
    q: gq.q, hl: gq.hl || "en-US", gl: gq.gl || "US", ceid: gq.ceid || "US:en"
  });
  const url = "https://news.google.com/rss/search?" + params.toString();
  let lastErr;
  for (let attempt = 0; attempt <= 3; attempt++) {
   try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 20000);
    const r = await fetch(url, { signal: ctl.signal, headers: { "user-agent": "Mozilla/5.0 (RaibbitRadar)", "cache-control": "no-cache" } });
    clearTimeout(t);
    if (r.status === 429) throw new Error("HTTP 429 限流");
    if (!r.ok) throw new Error("HTTP " + r.status);
    const xml = await r.text();
    const items = [];
    const re = /<item>([\s\S]*?)<\/item>/g;
    let m;
    while ((m = re.exec(xml)) && items.length < 50) {
      const block = m[1];
      const title = (block.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "";
      const link = (block.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || "";
      const desc = (block.match(/<description>([\s\S]*?)<\/description>/) || [])[1] || "";
      const date = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || "";
      const clean = (x) => String(x).replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
      const t2 = clean(title), l2 = clean(link);
      if (t2 && l2) items.push({
        sourceName: "GoogleNews·" + gq.tag, sourceId: "gnews", corp: 1,
        title: t2, url: l2, summary: clean(desc).slice(0, 1200),
        date: (() => { const t = Date.parse(date); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : ""; })(),
      });
    }
    log("抓取 gnews", gq.tag, items.length + " 条");
    return items;
   } catch (e) {
    lastErr = e;
    if (attempt < 3) {
      const wait = 4000 * (attempt + 1);
      log("gnews 重试", gq.tag, "第", attempt + 1, "次，等", wait, "ms：", e.message);
      await new Promise((r) => setTimeout(r, wait));
    }
   }
  }
  log("抓取失败 gnews", gq.tag, lastErr && lastErr.message);
  return [];
}

// ---------- 去重 ----------
function normUrl(u) {
  try {
    const x = new URL(u);
    const host = x.hostname.replace(/^www\./, "");
    return (host + x.pathname).replace(/\/+$/, "").toLowerCase();
  } catch {
    return String(u).replace(/^www\./, "").toLowerCase();
  }
}
function tipIdOf(item) {
  return "tip_" + createHash("sha1").update(normUrl(item.url)).digest("hex").slice(0, 20);
}
function titleKey(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, "").slice(0, 60);
}
function bigrams(s) {
  const t = titleKey(s);
  const set = new Set();
  for (let i = 0; i < t.length - 1; i++) set.add(t.slice(i, i + 2));
  return set;
}
function tooSimilar(a, b) {
  const A = bigrams(a), B = bigrams(b);
  if (!A.size || !B.size) return false;
  let inter = 0;
  for (const g of A) if (B.has(g)) inter++;
  return inter / Math.min(A.size, B.size) >= 0.7;
}

// ---------- 日期过滤（抓最近 DAYS 天）----------
function withinDays(dateStr, days) {
  if (!dateStr) return true; // 没日期就放行，后面靠去重和限量兜底
  const t = Date.parse(dateStr);
  if (!Number.isFinite(t)) return true;
  return Date.now() - t <= days * 86400000 + 86400000;
}

// ---------- xAI 拆角度（只翻译+拆角度，不发明事实）----------
async function chat(system, user, { retries = 2 } = {}) {
  const body = {
    model: MODEL,
    messages: [{ role: "system", content: system }, { role: "user", content: user }],
    temperature: 0.5,
    response_format: { type: "json_object" },
  };
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 90000);
      const r = await fetch(BASE + "/chat/completions", {
        method: "POST",
        signal: ctl.signal,
        headers: { "content-type": "application/json", authorization: "Bearer " + KEY },
        body: JSON.stringify(body),
      });
      clearTimeout(t);
      if (!r.ok) throw new Error("HTTP " + r.status + " " + (await r.text()).slice(0, 200));
      const j = await r.json();
      return j.choices?.[0]?.message?.content || "";
    } catch (e) {
      lastErr = e;
      log("xAI 重试", i + 1, e.message);
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
  throw lastErr;
}

function cleanAngles(list) {
  const arr = Array.isArray(list) ? list.slice(0, 4) : [];
  return arr.map((x) => ({
    title: String(x.title || "").replace(/[｜|]/g, "/").trim(),
    contrast: String(x.contrast || "").replace(/[｜|]/g, "/").trim(),
    audience: String(x.audience || "").replace(/[｜|]/g, "/").trim(),
    risk: String(x.risk || "").replace(/[｜|]/g, "/").trim(),
  })).filter((x) => x.title.length >= 6);
}

const SYS = "你是极其挑剔的中文科技内容主编，只输出合法 JSON。绝不编造原文没有的事实、数字或引语。";
function userPrompt(item) {
  return `下面是一条真实爆料（来源：${item.sourceName}，日期：${item.date}，链接：${item.url}）。
请把它翻成中文，并拆成 3 个彼此不同的中文解读角度。只翻译和拆解，不要发明原文没有的事实/数字/引语；不写疗效承诺、不用绝对化用语。

【爆料原文标题】${item.title}
【爆料摘要】${item.summary}

输出合法 JSON：{"titleZh":"中文标题","summaryZh":"中文摘要(一两句)","angles":[{"title":"问句钩子≤20字","contrast":"一句话极致反差","audience":"目标受众","risk":"合规注意一句话"}]}`;
}

// ---------- 写库（备份 → 原子替换）----------
async function publish(tipsWithAngles) {
  let index = [];
  try {
    index = JSON.parse(await readFile(TASKS_FILE, "utf8"));
  } catch (e) {
    throw new Error("读 tasks/index.json 失败: " + e.message);
  }
  const existingTipIds = new Set(index.map((t) => t.tipId).filter(Boolean));
  const existingUrls = new Set(index.map((t) => normUrl(t.url)).filter(Boolean));
  const nowIso = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");
  let created = 0;
  const reward = 40;
  for (const { item, obj } of tipsWithAngles) {
    const tipId = tipIdOf(item);
    const angles = cleanAngles(obj.angles);
    if (existingTipIds.has(tipId) || existingUrls.has(normUrl(item.url))) {
      log("跳过已存在", tipId, item.title.slice(0, 50));
      continue;
    }
    if (!angles.length) {
      log("跳过无角度", tipId, item.title.slice(0, 50));
      continue;
    }
    const title = String(obj.titleZh || item.title).trim();
    const base = {
      summary: String(obj.summaryZh || item.summary).trim(),
      sourceName: item.sourceName, date: item.date, url: item.url,
      tier: "", score: 0, contrastLine: "", memeHook: "", aiReason: "", hints: "", tags: [],
    };
    for (const angle of angles) {
      index.push({
        id: "t_" + createHash("sha1").update(tipId + angle.title + Math.random()).digest("hex").slice(0, 16),
        title, tipId, topic: item.topic || "life", ...base,
        angle, status: "open", reward,
        claimedBy: null, claimedAt: null, projectId: null, submittedAt: null,
        reviewedAt: null, reviewNote: "", createdAt: nowIso(),
      });
      created++;
    }
    existingTipIds.add(tipId);
    existingUrls.add(normUrl(item.url));
  }
  if (created) {
    const bak = TASKS_FILE + ".bak-" + Date.now();
    await copyFile(TASKS_FILE, bak);
    log("已备份", bak);
    const tmp = TASKS_FILE + ".tmp-" + process.pid;
    await writeFile(tmp, JSON.stringify(index, null, 2), "utf8");
    await (await import("node:fs/promises")).rename(tmp, TASKS_FILE);
  }
  return created;
}

// ---------- 主流程 ----------
async function main() {
  const FORCE = process.argv.includes("--force");
  // 用本地日期（服务器时区），不要用 UTC：否则凌晨时会被算成前一天，"每天一次"就和用户看到的日期对不上
  const nd = new Date();
  const today = `${nd.getFullYear()}-${String(nd.getMonth() + 1).padStart(2, "0")}-${String(nd.getDate()).padStart(2, "0")}`;
  log("=== 雷达每日更新开始", DRY ? "(dry-run)" : "(真实)", "MAX_TIPS=" + MAX_TIPS, "DAYS=" + DAYS);
  if (!DRY && !KEY) {
    log("缺少 RAIBBIT_AI_KEY，退出（dry-run 不需要）");
    await flushLog();
    process.exit(2);
  }

  // 当日额度：不再用「每天只跑一次」的锁——那样手动跑一次会把当天的定时任务挡掉，导致当天不再新增。
  // 改为全天累计不超过 DAILY_CAP 条爆料；--force 可无视额度。
  let st = {};
  try { st = JSON.parse(await readFile(STATE_FILE, "utf8")); } catch {}
  const tipsToday = st.date === today ? Number(st.tipsToday) || 0 : 0;
  const remain = FORCE ? MAX_TIPS : Math.min(MAX_TIPS, DAILY_CAP - tipsToday);
  if (remain <= 0) {
    log("今天已发布 " + tipsToday + " 条，已达当日额度 " + DAILY_CAP + " 条，跳过。");
    await flushLog();
    return;
  }
  if (tipsToday) log("今天已发布 " + tipsToday + " 条，本次最多再发 " + remain + " 条（当日额度 " + DAILY_CAP + "）");

  // 1) 抓全部源
  const all = [];
  for (const f of FEEDS) {
    const items = await fetchFeed(f);
    log("抓取", f.id, items.length + " 条");
    all.push(...items);
  }
  // 1b) Google News 关键词订阅（BCI 企业新闻专用）
  for (let gi = 0; gi < GNEWS_QUERIES.length; gi++) {
    if (gi) await new Promise((r) => setTimeout(r, 3000));  // 订阅之间留间隔，减少 429
    all.push(...await fetchGNews(GNEWS_QUERIES[gi]));
  }
  log("合计抓取", all.length, "条");

  // 2) 赛道过滤；日期分两档：优先近 DAYS 天的新料，不够再放宽到 MAX_DAYS 补满
  const onTopicAll = all.filter((x) => onTopic(x.title + " " + x.summary))
    .map((x) => ({ ...x, topic: topicOf(x.title + " " + x.summary, x.corp) }));
  const byDateDesc = (a, b) => String(b.date).localeCompare(String(a.date));
  const recent = onTopicAll.filter((x) => withinDays(x.date, DAYS)).sort(byDateDesc);
  const wider = onTopicAll.filter((x) => !withinDays(x.date, DAYS) && withinDays(x.date, MAX_DAYS)).sort(byDateDesc);
  const pool = [...recent, ...wider];
  log("赛道相关", onTopicAll.length, "条（脑机", onTopicAll.filter((x) => x.topic === "bci").length,
    "条 / 生命科学", onTopicAll.filter((x) => x.topic === "life").length, "条）；近", DAYS, "天", recent.length, "条；可放宽到", MAX_DAYS, "天兜底", wider.length, "条");

  // 3) 去重（URL 规范化 + 标题相似度 + 已在库里的 tipId/url）
  let index = [];
  try { index = JSON.parse(await readFile(TASKS_FILE, "utf8")); } catch {}
  const existingTipIds = new Set(index.map((t) => t.tipId).filter(Boolean));
  const existingUrls = new Set(index.map((t) => normUrl(t.url)).filter(Boolean));
  const seenUrls = new Set(existingUrls), seenTitles = [];
  const fresh = [];
  // 方向配比：BCI 最多占 60%，剩下的留给生命科学——两个方向都有稳定供给，BCI 不再被淹没也不会挤掉生命科学
  const bciPool = pool.filter((x) => x.topic === "bci");
  const lifePool = pool.filter((x) => x.topic === "life");
  const bciQuota = Math.min(bciPool.length, Math.max(1, Math.ceil(remain * 0.7)));
  const lifeQuota = Math.min(lifePool.length, remain - bciQuota);
  let bciUsed = 0, lifeUsed = 0;
  const take = (x, isBci) => {
    const id = tipIdOf(x), nu = normUrl(x.url);
    if (existingTipIds.has(id) || seenUrls.has(nu)) return;
    if (seenTitles.some((t) => tooSimilar(t, x.title))) return;
    if (isBci && bciUsed >= bciQuota) return;
    if (!isBci && lifeUsed >= lifeQuota) return;
    fresh.push({ ...x, tipId: id });
    seenUrls.add(nu); seenTitles.push(x.title);
    if (isBci) bciUsed++; else lifeUsed++;
  };
  // 交替取：BCI、生命科学、BCI、生命科学…，直到各自配额或总量满
  for (let i = 0; i < Math.max(bciPool.length, lifePool.length) && fresh.length < remain; i++) {
    if (i < bciPool.length) take(bciPool[i], true);
    if (fresh.length < remain && i < lifePool.length) take(lifePool[i], false);
  }
  // 某一方向不够时，用另一方向补满
  for (const x of [...bciPool, ...lifePool]) {
    if (fresh.length >= remain) break;
    take(x, x.topic === "bci");
  }
  const bciCnt = fresh.filter((x) => x.topic === "bci").length;
  log("去重后待发布", fresh.length, "条（脑机", bciCnt, "条 / 生命科学", fresh.length - bciCnt,
    "条；近", DAYS, "天新料", fresh.filter((x) => withinDays(x.date, DAYS)).length, "条）");
  for (const x of fresh) log("  待发布", x.tipId, x.date, x.sourceName, x.title.slice(0, 70));

  if (DRY) {
    log("dry-run 完成，不调用 xAI、不写库");
    await flushLog();
    return;
  }

  // 4) xAI 拆角度
  const ready = [];
  for (const item of fresh) {
    try {
      const raw = await chat(SYS, userPrompt(item));
      const obj = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
      ready.push({ item, obj });
      log("拆角度完成", item.tipId, (obj.angles || []).length + " 个");
    } catch (e) {
      log("拆角度失败，跳过", item.tipId, e.message);
    }
  }

  // 5) 发布入库
  const created = await publish(ready);
  // 只有真的发布了任务才累计当日额度：一无所获（网络/模型故障）时不记账，方便补跑
  if (created > 0) {
    try {
      await mkdir(dirname(STATE_FILE), { recursive: true });
      await writeFile(STATE_FILE, JSON.stringify({
        date: today, tipsToday: tipsToday + fresh.length, runs: (st.date === today ? Number(st.runs) || 0 : 0) + 1,
        created, at: new Date().toISOString()
      }, null, 2), "utf8");
    } catch (e) {
      log("写状态文件失败（不影响已发布任务）", e.message);
    }
  } else {
    log("本次没有发布任何任务，可稍后补跑（node tools/radar-daily.mjs）");
  }
  log("=== 完成，新发布任务", created, "个");
  await flushLog();
}

main().catch(async (e) => {
  log("致命错误", e.stack || e.message);
  await flushLog();
  process.exit(1);
});
