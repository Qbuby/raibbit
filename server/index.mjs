// Raibbit AI 爆款流水线 · 服务端
// 无框架、无构建步骤：node index.mjs
import { createServer } from "node:http";
import { gzip } from "node:zlib";
import { promisify } from "node:util";
import { createReadStream } from "node:fs";
import { stat, readFile } from "node:fs/promises";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createAssetStore, ASSET_TYPES } from "./store/assets.mjs";
import { createProjectStore } from "./store/projects.mjs";
import { createUserStore, DEFAULT_REWARD, FREE_TOPUP, MEMBER_FEE, TOPUP_DAILY_CAP, TOPUP_OPTIONS } from "./store/users.mjs";
import { createTaskStore } from "./store/tasks.mjs";
import { createSessions, hashPassword, tokenFromReq, verifyPassword } from "./lib/auth.mjs";
import { findRaea } from "./lib/raea.mjs";
import { attachLogging } from "./lib/log.mjs";
import { loadSkillText } from "./lib/skill.mjs";
import { downloadAndImport, searchMusic } from "./lib/music.mjs";
import { deleteTemplate, getTemplate, listTemplates, prewarmPreviews, queueInfo, renderAnimation, saveTemplate, templatePreview } from "./anim/index.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = process.env.RAIBBIT_DATA || join(HERE, "data");
attachLogging(DATA);
const WEB_FILE = join(HERE, "..", "dist", "ai-pipeline.html");
const PORT = Number(process.env.PORT || 8787);
const MAX_UPLOAD = Number(process.env.RAIBBIT_MAX_UPLOAD || 300 * 1024 * 1024); // 300MB

const assets = createAssetStore(DATA);
const projects = createProjectStore(DATA);
const users = createUserStore(DATA);
const tasks = createTaskStore(DATA);
const sessions = createSessions();

/* ---------------------------------------------------------------- 鉴权小工具 */
const httpErr = (status, message, extra) => Object.assign(new Error(message), { status, ...(extra || {}) });

/** 取当前登录用户；没登录返回 null（不抛错，由调用方决定要不要拦） */
async function currentUser(req) {
  const uid = sessions.get(tokenFromReq(req));
  if (!uid) return null;
  return users.get(uid);
}
async function requireUser(req) {
  const u = await currentUser(req);
  if (!u) throw httpErr(401, "请先登录", { code: "not-logged-in" });
  return u;
}
async function requireAdmin(req) {
  const u = await requireUser(req);
  if (u.role !== "admin") throw httpErr(403, "只有管理员可以操作", { code: "not-admin" });
  return u;
}


/* ---------------------------------------------------------------- 工具 */
const gzipAsync = promisify(gzip);

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store"
  });
  res.end(body);
}

function readBody(req, max = MAX_UPLOAD) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > max) {
        reject(Object.assign(new Error(`请求体超过上限 ${Math.round(max / 1048576)}MB`), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readJson(req) {
  const buf = await readBody(req, 8 * 1024 * 1024);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString("utf8")); }
  catch (e) { throw Object.assign(new Error("请求体不是合法 JSON"), { status: 400 }); }
}

/** 支持 Range 的文件响应（<video>/<audio> 拖动进度条必须靠它） */
async function sendFile(req, res, path, mime, downloadName, cacheControl = "private, max-age=3600") {
  let st;
  try { st = await stat(path); } catch (e) { return sendJson(res, 404, { error: "文件不存在" }); }
  const total = st.size;
  const headers = {
    "content-type": mime,
    "accept-ranges": "bytes",
    "cache-control": cacheControl
  };
  if (downloadName) headers["content-disposition"] = `inline; filename*=UTF-8''${encodeURIComponent(downloadName)}`;

  const range = req.headers.range;
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range);
  if (m && (m[1] || m[2])) {
    let start = m[1] ? parseInt(m[1], 10) : 0;
    let end = m[2] ? parseInt(m[2], 10) : total - 1;
    if (m[1] === "" && m[2] !== "") {           // 后缀区间：最后 N 字节
      start = Math.max(0, total - parseInt(m[2], 10));
      end = total - 1;
    }
    if (start > end || start >= total) {
      res.writeHead(416, { "content-range": `bytes */${total}` });
      return res.end();
    }
    end = Math.min(end, total - 1);
    res.writeHead(206, { ...headers, "content-range": `bytes ${start}-${end}/${total}`, "content-length": end - start + 1 });
    return createReadStream(path, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, "content-length": total });
  createReadStream(path).pipe(res);
}

const q = (url, k) => url.searchParams.get(k);

/* ---------------------------------------------------------------- 路由 */
async function route(req, res, url) {
  const p = url.pathname;
  const method = req.method;
  let m;

  // ---- 健康检查 ----
  if (p === "/api/health" && method === "GET") {
    return sendJson(res, 200, { ok: true, data: DATA, types: ASSET_TYPES, memberFee: MEMBER_FEE });
  }

  // ---- 账号与会话 ----
  if (p === "/api/auth/register" && method === "POST") {
    const body = await readJson(req);
    const name = String(body.username || "").trim();
    const password = String(body.password || "");
    if (name.length < 2 || name.length > 24) return sendJson(res, 400, { error: "用户名要 2–24 个字符" });
    if (password.length < 6) return sendJson(res, 400, { error: "密码至少 6 位" });
    const { hash, salt } = hashPassword(password);
    const user = await users.create({ username: name, passHash: hash, salt });
    const token = sessions.issue(user.id);
    return sendJson(res, 201, { token, user: users.pub(user) });
  }

  if (p === "/api/auth/login" && method === "POST") {
    const body = await readJson(req);
    const user = await users.findByName(body.username || "");
    // 用户不存在和密码错给同一句话，避免被用来探测哪些用户名存在
    if (!user || !verifyPassword(body.password || "", user.passHash, user.salt)) {
      return sendJson(res, 401, { error: "用户名或密码不对", code: "bad-credentials" });
    }
    const token = sessions.issue(user.id);
    return sendJson(res, 200, { token, user: users.pub(user) });
  }

  if (p === "/api/auth/logout" && method === "POST") {
    sessions.revoke(tokenFromReq(req));
    return sendJson(res, 200, { ok: true });
  }

  if (p === "/api/auth/me" && method === "GET") {
    const u = await currentUser(req);
    return u ? sendJson(res, 200, { user: users.pub(u) }) : sendJson(res, 401, { error: "未登录", code: "not-logged-in" });
  }

  // ---- 积分 ----
  if (p === "/api/credits/grant" && method === "POST") {
    await requireAdmin(req);
    const body = await readJson(req);
    const { user } = await users.adjust(body.userId, Number(body.amount), body.reason || "admin-grant", body.ref || "");
    return sendJson(res, 200, { user: users.pub(user) });
  }

  // 内测期免费充值：不走支付，直接入账。只允许固定档位 + 单日上限。
  // 关闭方式：环境变量 RAIBBIT_FREE_TOPUP=0（见 store/users.mjs 的 FREE_TOPUP）。
  if (p === "/api/credits/topup" && method === "GET") {
    const u = await requireUser(req);
    return sendJson(res, 200, {
      enabled: FREE_TOPUP,
      options: TOPUP_OPTIONS,
      dailyCap: TOPUP_DAILY_CAP,
      today: await users.topupToday(u.id)
    });
  }

  if (p === "/api/credits/topup" && method === "POST") {
    const u = await requireUser(req);
    const body = await readJson(req);
    try {
      const r = await users.freeTopup(u.id, body.amount);
      return sendJson(res, 200, { user: users.pub(r.user), charged: r.entry.delta, today: r.today });
    } catch (e) {
      return sendJson(res, e.status || 400, { error: e.message, code: e.code, today: e.today, cap: e.cap });
    }
  }

  if (p === "/api/users" && method === "GET") {
    await requireAdmin(req);
    return sendJson(res, 200, { items: await users.list() });
  }

  if ((m = /^\/api\/users\/([A-Za-z0-9_]+)\/ledger$/.exec(p)) && method === "GET") {
    const u = await requireUser(req);
    if (u.role !== "admin" && u.id !== m[1]) return sendJson(res, 403, { error: "只能看自己的积分明细", code: "forbidden" });
    return sendJson(res, 200, { entries: await users.ledger(m[1]) });
  }

  // ---- 任务（= 爆料的一个解读角度）----
  // 门禁在这里生效：非成员 / 未登录时服务端就不下发摘要与角度细节，只给标题和角度钩子
  // scope=market 只给待认领（认领完就从大厅消失）；mine 要登录；review 要管理员
  if (p === "/api/tasks" && method === "GET") {
    const u = await currentUser(req);
    const scope = q(url, "scope") || "market";
    if (scope === "mine" && !u) return sendJson(res, 401, { error: "请先登录", code: "not-logged-in" });
    if (scope === "review" && (!u || u.role !== "admin")) return sendJson(res, 403, { error: "只有管理员可以看待审列表", code: "not-admin" });
    const full = Boolean(u && (u.memberSince || u.role === "admin"));
    const items = await tasks.list({ full, scope, userId: u ? u.id : "" });
    return sendJson(res, 200, { items, full, scope, memberFee: MEMBER_FEE });
  }

  if (p === "/api/tasks" && method === "POST") {
    await requireAdmin(req);
    return sendJson(res, 201, { task: await tasks.create(await readJson(req)) });
  }

  // 一条爆料按解读角度拆成 N 个任务（幂等：同 tipId 不重复创建）
  if (p === "/api/tasks/from-tip" && method === "POST") {
    await requireAdmin(req);
    const body = await readJson(req);
    const r = await tasks.createFromTip({ tip: body.tip || {}, angles: body.angles || [], reward: body.reward });
    return sendJson(res, r.created.length ? 201 : 200, r);
  }

  if ((m = /^\/api\/tasks\/([A-Za-z0-9_]+)$/.exec(p)) && method === "GET") {
    const u = await requireUser(req);
    const full = Boolean(u.memberSince || u.role === "admin");
    const t = await tasks.get(m[1], full);
    return t ? sendJson(res, 200, { task: t, full }) : sendJson(res, 404, { error: "任务不存在" });
  }

  // 认领：先占住任务再扣入盟费——顺序反了会出现「扣了费却没拿到任务」
  if ((m = /^\/api\/tasks\/([A-Za-z0-9_]+)\/claim$/.exec(p)) && method === "POST") {
    const u = await requireUser(req);
    // 管理员本身就有全部权限，不收入盟费（与前端判断保持一致）
    const needFee = !u.memberSince && u.role !== "admin";
    // 先只读校验一遍：任务被占 / 积分不够就直接拒，一分钱不动
    const peek = await tasks.get(m[1], false);
    if (!peek) return sendJson(res, 404, { error: "任务不存在" });
    if (peek.status !== "open") return sendJson(res, 409, { error: "这个任务已被别人认领", code: "already-claimed", status: peek.status });
    if (needFee && u.credits < MEMBER_FEE) {
      return sendJson(res, 402, { error: `入盟需要 ${MEMBER_FEE} 积分，现有 ${u.credits}`, code: "need-credits", credits: u.credits, need: MEMBER_FEE });
    }
    // 占住任务（串行，第二个抢的人拿 409）
    let task;
    try {
      task = await tasks.claim(m[1], u.id);
    } catch (e) {
      return sendJson(res, e.status || 409, { error: e.message, code: e.code });
    }
    // 占到了才扣费；万一扣费失败（并发把余额花掉了）就把任务放回去，不白收钱
    let charged = 0;
    if (needFee) {
      try {
        const r = await users.joinAlliance(u.id);
        charged = r.charged;
      } catch (e) {
        await tasks.release(m[1], u.id).catch(() => {});
        return sendJson(res, e.status || 402, { error: e.message, code: e.code || "need-credits", credits: e.credits, need: e.need });
      }
    }
    const fresh = await users.get(u.id);
    return sendJson(res, 200, { task, user: users.pub(fresh), charged });
  }

  if ((m = /^\/api\/tasks\/([A-Za-z0-9_]+)\/release$/.exec(p)) && method === "POST") {
    const u = await requireUser(req);
    return sendJson(res, 200, { task: await tasks.release(m[1], u.id) });
  }

  if ((m = /^\/api\/tasks\/([A-Za-z0-9_]+)\/submit$/.exec(p)) && method === "POST") {
    const u = await requireUser(req);
    const body = await readJson(req);
    return sendJson(res, 200, { task: await tasks.submit(m[1], u.id, body.projectId || "") });
  }

  if ((m = /^\/api\/tasks\/([A-Za-z0-9_]+)\/review$/.exec(p)) && method === "POST") {
    await requireAdmin(req);
    const body = await readJson(req);
    const task = await tasks.review(m[1], { approve: Boolean(body.approve), note: body.note, reward: body.reward });
    let rewardUser = null;
    if (body.approve && task.claimedBy) {
      const amount = Number(body.reward) > 0 ? Number(body.reward) : (task.reward || DEFAULT_REWARD);
      const { user } = await users.adjust(task.claimedBy, amount, "task-reward", task.id);
      rewardUser = users.pub(user);
    }
    return sendJson(res, 200, { task, rewardUser });
  }

  // ---- 资产库 ----
  if (p === "/api/assets" && method === "GET") {
    return sendJson(res, 200, { items: await assets.list(q(url, "type") || undefined) });
  }

  if (p === "/api/assets" && method === "POST") {
    const type = q(url, "type");
    const name = q(url, "name") || "file";
    const bytes = await readBody(req);
    const asset = await assets.add({
      type, name, bytes,
      mime: req.headers["content-type"] || undefined,
      source: q(url, "source") || "upload"
    });
    return sendJson(res, 201, { asset });
  }

  if (p === "/api/assets/import-url" && method === "POST") {
    const body = await readJson(req);
    if (!body.url || !/^https?:\/\//i.test(body.url)) return sendJson(res, 400, { error: "url 必须是 http(s)" });
    const r = await fetch(body.url, { redirect: "follow" });
    if (!r.ok) return sendJson(res, 502, { error: `下载失败 HTTP ${r.status}` });
    const buf = Buffer.from(await r.arrayBuffer());
    const asset = await assets.add({
      type: body.type,
      name: body.name || decodeURIComponent(new URL(body.url).pathname.split("/").pop() || "download"),
      bytes: buf,
      mime: r.headers.get("content-type") || undefined,
      source: body.source || "url",
      license: body.license || "",
      attribution: body.attribution || "",
      meta: body.meta || {}
    });
    return sendJson(res, 201, { asset });
  }

  if ((m = /^\/api\/assets\/([A-Za-z0-9_]+)$/.exec(p))) {
    if (method === "GET") {
      const asset = await assets.get(m[1]);
      return asset ? sendJson(res, 200, { asset }) : sendJson(res, 404, { error: "资产不存在" });
    }
    if (method === "PATCH") {
      const asset = await assets.update(m[1], await readJson(req));
      return asset ? sendJson(res, 200, { asset }) : sendJson(res, 404, { error: "资产不存在" });
    }
    if (method === "DELETE") {
      const ok = await assets.remove(m[1]);
      return sendJson(res, ok ? 200 : 404, ok ? { ok: true } : { error: "资产不存在" });
    }
  }

  if ((m = /^\/api\/assets\/([A-Za-z0-9_]+)\/file$/.exec(p)) && method === "GET") {
    const asset = await assets.get(m[1]);
    if (!asset) return sendJson(res, 404, { error: "资产不存在" });
    return sendFile(req, res, assets.filePath(asset), asset.mime, asset.name);
  }

  // ---- douyin-viral-news 技能原文（文案工坊拼提示词用；读不到就返回 ok:false，前端退回内置规则）----
  if (p === "/api/skill" && method === "GET") {
    const s = await loadSkillText();
    return sendJson(res, 200, { ok: s.ok, dir: s.dir, files: s.files, text: s.ok ? s.text : "" });
  }

  // ---- 开源配乐（Wikimedia Commons）----
  if (p === "/api/music/search" && method === "GET") {
    try {
      return sendJson(res, 200, { tracks: await searchMusic(q(url, "q"), Number(q(url, "limit")) || 12) });
    } catch (e) {
      return sendJson(res, 502, { error: e.message || "搜曲失败" });
    }
  }
  if (p === "/api/music/import" && method === "POST") {
    try {
      const body = await readJson(req);
      const asset = await downloadAndImport(body, assets);
      return sendJson(res, 201, { asset });
    } catch (e) {
      return sendJson(res, 502, { error: e.message || "导入配乐失败" });
    }
  }

  // ---- 工程 ----
  if (p === "/api/projects" && method === "GET") {
    return sendJson(res, 200, { items: await projects.list() });
  }
  if (p === "/api/projects" && method === "POST") {
    const cfg = await projects.create(await readJson(req));
    return sendJson(res, 201, { project: cfg });
  }
  if ((m = /^\/api\/projects\/([A-Za-z0-9_-]+)$/.exec(p))) {
    if (method === "GET") {
      const cfg = await projects.get(m[1]);
      return cfg ? sendJson(res, 200, { project: cfg }) : sendJson(res, 404, { error: "工程不存在" });
    }
    if (method === "PUT") {
      const cfg = await projects.save(m[1], await readJson(req));
      return sendJson(res, 200, { project: cfg });
    }
    if (method === "DELETE") {
      const ok = await projects.remove(m[1]);
      return sendJson(res, ok ? 200 : 404, ok ? { ok: true } : { error: "工程不存在" });
    }
  }

  // ---- 代码动画（raea）----
  if (p === "/api/anim/status" && method === "GET") {
    const raea = await findRaea();
    return sendJson(res, 200, {
      raea: { found: Boolean(raea.exe), version: raea.exe ? raea.version : null, error: raea.error || null },
      queue: queueInfo(),
    });
  }

  if (p === "/api/anim/templates" && method === "GET") {
    return sendJson(res, 200, { items: await listTemplates(DATA) });
  }

  // 存自定义模板（用户另存 / AI 写的新动画）。源码检查不过返回 422 + detail
  if (p === "/api/anim/templates" && method === "POST") {
    const saved = await saveTemplate(DATA, await readJson(req));
    prewarmPreviews(DATA); // 新模板的缩略图在后台补上，不耽误返回
    return sendJson(res, 201, saved);
  }

  // 模板缩略图：raea 用示例参数渲的一帧。地址带版本号，可以长缓存
  if ((m = /^\/api\/anim\/templates\/([A-Za-z0-9_-]+)\/preview$/.exec(p)) && method === "GET") {
    const pv = await templatePreview(DATA, m[1]);
    return sendFile(req, res, pv.file, "image/png", null, "public, max-age=31536000, immutable");
  }

  if ((m = /^\/api\/anim\/templates\/([A-Za-z0-9_-]+)$/.exec(p))) {
    if (method === "GET") {
      const template = await getTemplate(DATA, m[1]);
      return template ? sendJson(res, 200, { template }) : sendJson(res, 404, { error: "模板不存在" });
    }
    if (method === "DELETE") {
      await deleteTemplate(DATA, m[1]);
      return sendJson(res, 200, { ok: true });
    }
  }

  // 渲染一段动画并入素材库（type=slide）。body: { template | source, props, seconds, width, height, name }
  // 浏览器中途断开就取消渲染，不让引擎白跑
  if (p === "/api/anim/render" && method === "POST") {
    const body = await readJson(req);
    const ac = new AbortController();
    res.on("close", () => { if (!res.writableEnded) ac.abort(); });
    const r = await renderAnimation({
      dataDir: DATA,
      assets,
      template: typeof body.template === "string" ? body.template : undefined,
      source: typeof body.source === "string" ? body.source : undefined,
      props: body.props && typeof body.props === "object" ? body.props : undefined,
      seconds: body.seconds,
      width: body.width,
      height: body.height,
      name: body.name,
      signal: ac.signal,
    });
    return sendJson(res, 201, r);
  }

  // ---- 前端（单文件，由服务端托管）----
  if ((p === "/" || p === "/index.html") && method === "GET") {
    try {
      const buf = await readFile(WEB_FILE);
      // 单文件前端有 900 多 KB：支持 gzip 后能压到四分之一左右，
      // 走慢速链路（比如 SSH 隧道）时这是能不能加载完的关键
      const acceptsGzip = /\bgzip\b/.test(String(req.headers["accept-encoding"] || ""));
      if (acceptsGzip) {
        const gz = await gzipAsync(buf);
        res.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "content-encoding": "gzip",
          "content-length": gz.length,
          "cache-control": "no-store",
          vary: "Accept-Encoding"
        });
        return res.end(gz);
      }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-length": buf.length, "cache-control": "no-store" });
      return res.end(buf);
    } catch (e) {
      res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      return res.end(`前端文件不存在：${WEB_FILE}\n先在项目根目录跑 node build.mjs`);
    }
  }

  return sendJson(res, 404, { error: `未知路由 ${method} ${p}` });
}

/* ---------------------------------------------------------------- 启动 */
const server = createServer((req, res) => {
  // 浏览器关页面 / 取消加载 / 拖视频进度条都会中途掐断连接：这些错误自己吞掉，别变成没接住的异常
  req.on("error", () => {});
  res.on("error", () => {});
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  // 访问日志（媒体流的正常响应不记，拖一次进度条就是几十条）
  const t0 = Date.now();
  res.on("finish", () => {
    const media = /\/file$/.test(url.pathname) && res.statusCode < 400;
    if (!media) console.log(`${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - t0}ms`);
  });
  route(req, res, url).catch((err) => {
    const status = err && err.status ? err.status : 500;
    if (status >= 500) console.error("[raibbit]", err);
    if (!res.headersSent && !res.destroyed) {
      // 带上调用方要用的附加信息（缺哪些必填项 / 出错的组件 / 错误码）
      const extra = {};
      for (const k of ["code", "missing", "component", "credits", "need", "status"]) if (err && err[k] !== undefined) extra[k] = err[k];
      sendJson(res, status, { error: err && err.message ? err.message : "服务器错误", ...extra });
    } else res.end();
  });
});
server.on("clientError", (err, socket) => {
  // 对端先断开时写 socket 会抛，包一层再结束
  try { socket.end("HTTP/1.1 400 Bad Request\r\n\r\n"); } catch (e) { try { socket.destroy(); } catch (e2) { /* 已断开 */ } }
});

// 监听地址：默认只听本机（单机自用最安全）；要对外提供服务时设 RAIBBIT_HOST=0.0.0.0
const HOST = process.env.RAIBBIT_HOST || "127.0.0.1";
server.listen(PORT, HOST, () => {
  console.log(`Raibbit 服务端已启动： http://${HOST === "0.0.0.0" ? "127.0.0.1" : HOST}:${PORT}${HOST === "0.0.0.0" ? "（已对外监听）" : ""}`);
  console.log(`数据目录： ${DATA}`);
  console.log(`前端文件： ${WEB_FILE}`);
  // 代码动画模板的缩略图在后台预热（每张十几秒），不耽误启动
  prewarmPreviews(DATA);
});
