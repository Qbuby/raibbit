/**
 * 集成测试：免认领进视频工坊的按次入场费。
 * 用临时数据目录起一个真实服务，覆盖：未登录 / 管理员 / 无任务扣费 / 余额不足 402 / 有认领任务免费。
 * 用法：node tools/test-studio-fee.mjs
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 8800 + Math.floor(Math.random() * 500);   // 随机端口：避免撞上本机已在跑的旧服务
const BASE = `http://127.0.0.1:${PORT}`;
const DATA = mkdtempSync(join(tmpdir(), "raibbit-studio-test-"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}  ${detail === undefined ? "" : JSON.stringify(detail)}`); }
}

async function call(path, { method = "GET", token = "", body } = {}) {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = "Bearer " + token;
  const r = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let j = {};
  try { j = await r.json(); } catch { /* 非 JSON */ }
  return { status: r.status, j };
}

const srv = spawn(process.execPath, ["server/index.mjs"], {
  cwd: ROOT,
  env: { ...process.env, RAIBBIT_DATA: DATA, PORT: String(PORT), RAIBBIT_HOST: "127.0.0.1" },
  stdio: ["ignore", "pipe", "pipe"],
});
let srvErr = "";
srv.stderr.on("data", (d) => { srvErr += d; });

async function waitHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await call("/api/health");
      if (r.status === 200) return r.j;
    } catch { /* 还没起来 */ }
    await sleep(500);
  }
  throw new Error("服务 30 秒内没起来:\n" + srvErr.slice(-1500));
}

try {
  const health = await waitHealth();
  console.log("== 健康检查 ==");
  // 必须连到自己启动的那个服务：端口上若已有别的服务，data 目录对不上，直接判失败
  const sameDir = String(health.data || "").replace(/\\/g, "/").toLowerCase() === DATA.replace(/\\/g, "/").toLowerCase();
  if (!sameDir) throw new Error(`端口 ${PORT} 上是别的服务（data=${health.data}，应为 ${DATA}），放弃测试`);
  check("studioFee 暴露为 20", health.studioFee === 20, health);

  console.log("== 注册 ==");
  const admin = await call("/api/auth/register", { method: "POST", body: { username: "boss", password: "secret123" } });
  check("第一个账号是管理员", admin.status === 201 && admin.j.user.role === "admin", admin.j);
  const u2 = await call("/api/auth/register", { method: "POST", body: { username: "alice", password: "secret123" } });
  check("第二个账号是普通用户，赠送 120 积分", u2.status === 201 && u2.j.user.role === "user" && u2.j.user.credits === 120, u2.j);
  const u3 = await call("/api/auth/register", { method: "POST", body: { username: "bob", password: "secret123" } });
  const adminTok = admin.j.token, aliceTok = u2.j.token, bobTok = u3.j.token;

  console.log("== 入场费 ==");
  const noAuth = await call("/api/studio/enter", { method: "POST", body: "{}" });
  check("未登录被拒 401", noAuth.status === 401, noAuth.j);

  const a1 = await call("/api/studio/enter", { method: "POST", token: aliceTok, body: "{}" });
  check("无任务：扣 20，余额 120→100", a1.status === 200 && a1.j.charged === 20 && a1.j.user.credits === 100, a1.j);

  const a2 = await call("/api/studio/enter", { method: "POST", token: aliceTok, body: "{}" });
  check("再进一次：再扣 20，余额 100→80", a2.status === 200 && a2.j.charged === 20 && a2.j.user.credits === 80, a2.j);

  const ad = await call("/api/studio/enter", { method: "POST", token: adminTok, body: "{}" });
  check("管理员免费", ad.status === 200 && ad.j.charged === 0 && ad.j.reason === "admin", ad.j);

  // 余额不足：alice 还剩 80，再扣 4 次到 0，第 5 次应 402
  let last = null;
  for (let i = 0; i < 5; i++) last = await call("/api/studio/enter", { method: "POST", token: aliceTok, body: "{}" });
  check("余额不足：402 且带 code/credits/need", last.status === 402 && last.j.code === "need-credits" && last.j.credits === 0 && last.j.need === 20, last.j);

  // 账本留痕
  const ledger = await call(`/api/users/${u2.j.user.id}/ledger`, { token: adminTok });
  const studioEntries = (ledger.j.entries || []).filter((e) => e.reason === "studio-entry");
  // alice：先扣 2 次（120→80），循环里再成功 4 次（80→0），第 7 次 402 → 共 6 笔
  check("账本里有 6 笔 studio-entry 扣费记录", studioEntries.length === 6 && studioEntries.every((e) => e.delta === -20), studioEntries.length);

  console.log("== 有认领任务时免费 ==");
  const task = await call("/api/tasks", { method: "POST", token: adminTok, body: { title: "测试任务：脑机接口新进展", reward: 40 } });
  check("管理员发布任务成功", task.status === 201 && task.j.task && task.j.task.id, task.j);
  const claim = await call(`/api/tasks/${task.j.task.id}/claim`, { method: "POST", token: bobTok, body: "{}" });
  check("bob 认领成功（扣入盟费 100，余额 120→20）", claim.status === 200 && claim.j.user.credits === 20, claim.j);
  const bob = await call("/api/studio/enter", { method: "POST", token: bobTok, body: "{}" });
  check("有认领中的任务：免费", bob.status === 200 && bob.j.charged === 0 && bob.j.reason === "has-claimed-task", bob.j);
  check("免费时余额不变", bob.j.user.credits === 20, bob.j.user);

  console.log("== 任务列表返回 createdAt（时间筛选依赖）==");
  // 大厅只看待认领，唯一那条已被 bob 认领 → 用 bob 的「我的任务」列表来验
  const list = await call("/api/tasks?scope=mine", { token: bobTok });
  const items = list.j.items || [];
  check("任务带 createdAt 字符串", items.length > 0 && items.every((t) => typeof t.createdAt === "string" && t.createdAt.length > 0), items.length);
  check("刚发布的任务 createdAt 是今天", items.length > 0 && items[0].createdAt.slice(0, 10) === new Date().toISOString().slice(0, 10), items[0] && items[0].createdAt);

  console.log(`\n结果：通过 ${pass}，失败 ${fail}`);
} catch (e) {
  console.error("测试异常:", e.message);
  fail++;
} finally {
  srv.kill("SIGTERM");
  await sleep(300);
  try { rmSync(DATA, { recursive: true, force: true }); } catch { /* 忽略 */ }
}
process.exit(fail ? 1 : 0);
