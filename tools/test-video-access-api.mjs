/** 端到端测试：视频权益 API（临时数据目录，随机端口，不碰线上/真实用户） */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const ROOT = "D:/program/raibbit";
const DATA = mkdtempSync(join(tmpdir(), "rb-va-"));
const PORT = 38000 + Math.floor(Math.random() * 8000);
const BASE = `http://127.0.0.1:${PORT}`;
const srv = spawn(process.execPath, ["server/index.mjs"], {
  cwd: ROOT, env: { ...process.env, RAIBBIT_DATA: DATA, PORT: String(PORT), RAIBBIT_HOST: "127.0.0.1", RAIBBIT_CAN_RECONCILE: "1" },
  stdio: ["ignore", "pipe", "pipe"]
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log("  ✓ " + n); } else { fail++; console.log("  ✗ " + n + " " + JSON.stringify(d)); } };
async function call(path, { method = "GET", token = "", body } = {}) {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = "Bearer " + token;
  const r = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, j };
}
try {
  for (let i = 0; i < 60; i++) { try { if ((await call("/api/health")).status === 200) break; } catch {} await sleep(300); }
  const h = (await call("/api/health")).j;
  ok("health 不再发 studioFee，改发 videoPlan", h.studioFee === undefined && h.videoPlan === "starter-free-first", h);

  const adm = await call("/api/auth/register", { method: "POST", body: { username: "boss", password: "123456" } }); // 首个账号=管理员
  const a = await call("/api/auth/register", { method: "POST", body: { username: "alice", password: "123456" } });
  const b = await call("/api/auth/register", { method: "POST", body: { username: "bob", password: "123456" } });
  const ta = a.j.token, tb = b.j.token, tadm = adm.j.token;

  const e1 = await call("/api/studio/enter", { method: "POST", token: ta, body: "{}" });
  ok("旧入场费路由不再扣积分，返回权益信息", e1.j.charged === 0 && e1.j.access.plan === "starter", e1.j);

  const info0 = await call("/api/video-access", { token: ta });
  ok("新用户 trialState=available", info0.j.trialState === "available", info0.j);

  const r1 = await call("/api/video-access/reserve", { method: "POST", token: ta, body: { rootId: "rootA" } });
  ok("首条预留 trial", r1.j.kind === "trial", r1.j);
  const r2 = await call("/api/video-access/reserve", { method: "POST", token: ta, body: { rootId: "rootA" } });
  ok("同作品重试幂等", r2.j.kind === "trial" && r2.j.ticket === r1.j.ticket, r2.j);
  const c1 = await call("/api/video-access/conclude", { method: "POST", token: ta, body: { rootId: "rootA", ticket: r1.j.ticket, outcome: "validated_video" } });
  ok("首条成片确认后 trialState=used", c1.j.trialState === "used", c1.j);
  const rev = await call("/api/video-access/reserve", { method: "POST", token: ta, body: { rootId: "rootA", revision: 2 } });
  ok("首条返修免费", rev.j.kind === "revision", rev.j);
  const r3 = await call("/api/video-access/reserve", { method: "POST", token: ta, body: { rootId: "rootB" } });
  ok("第二条要求核款 990 分", r3.j.kind === "payment_required" && r3.j.amountFen === 990, r3.j);

  const o1 = await call("/api/video-access/orders", { method: "POST", token: ta, body: "{}" });
  const o2 = await call("/api/video-access/orders", { method: "POST", token: ta, body: "{}" });
  ok("订单幂等复用", o1.j.order.code === o2.j.order.code && o1.j.order.amountFen === 990, o1.j);
  const code = o1.j.order.code;
  const rep = await call(`/api/video-access/orders/${code}/reported`, { method: "POST", token: ta, body: "{}" });
  ok("用户自报只变 review，不授权", rep.j.order.state === "review" && rep.j.plan === "starter", rep.j);
  const repOther = await call(`/api/video-access/orders/${code}/reported`, { method: "POST", token: tb, body: "{}" });
  ok("他人无法报告订单", repOther.status === 403, repOther);

  const orders = await call("/api/admin/video-access/orders", { token: tadm });
  ok("核款员可查订单列表", orders.status === 200 && orders.j.items.some((x) => x.code === code), orders);
  const bad = await call(`/api/admin/video-access/${code}/review`, { method: "POST", token: tadm, body: { decision: "approve", amountFen: 99, matchedCode: code, receipt: "wx-txn-alice-001" } });
  ok("金额/凭据不匹配被拒", bad.status === 400, bad);
  const good = await call(`/api/admin/video-access/${code}/review`, { method: "POST", token: tadm, body: { decision: "approve", amountFen: 990, matchedCode: code, receipt: "wx-txn-alice-001" } });
  ok("核款通过后 unlimited", good.j.plan === "unlimited", good.j);
  const r4 = await call("/api/video-access/reserve", { method: "POST", token: ta, body: { rootId: "rootB" } });
  ok("已开通后第二条放行", r4.j.kind === "unlimited", r4.j);

  const bobOrder = await call("/api/video-access/orders", { method: "POST", token: tb, body: "{}" });
  await call(`/api/video-access/orders/${bobOrder.j.order.code}/reported`, { method: "POST", token: tb, body: "{}" });
  const dup = await call(`/api/admin/video-access/${bobOrder.j.order.code}/review`, { method: "POST", token: tadm, body: { decision: "approve", amountFen: 990, matchedCode: bobOrder.j.order.code, receipt: "wx-txn-alice-001" } });
  ok("同笔收款不能给第二个账号开通", dup.status === 409, dup);

  // 服务端颁发 rootId + 工程归属/根 ID 不可被请求体篡改
  const c = await call("/api/auth/register", { method: "POST", body: { username: "carol", password: "123456" } });
  const tc = c.j.token, carolId = c.j.user.id;
  const c0 = await call("/api/video-access/reserve", { method: "POST", token: tc, body: {} });
  ok("新作品不传 rootId 时由服务端颁发", c0.j.kind === "trial" && /^w_[0-9a-f]{20}$/.test(c0.j.rootId), c0.j);
  const pendingRoot = c0.j.rootId;
  const pj = await call("/api/projects", { method: "POST", token: tc, body: { name: "作品B", slides: [1], rootId: pendingRoot } });
  ok("工程创建时服务端记录归属", pj.status === 201 && pj.j.project.ownerId === carolId, pj.j);
  const pjRes = await call("/api/video-access/reserve", { method: "POST", token: tc, body: { projectId: pj.j.project.id } });
  ok("按工程预留沿用同一 rootId", pjRes.j.kind === "trial" && pjRes.j.rootId === pendingRoot, pjRes.j);
  const otherRes = await call("/api/video-access/reserve", { method: "POST", token: tadm, body: { projectId: pj.j.project.id } });
  ok("他人工程不能预留", otherRes.status === 403, otherRes);
  const put = await call(`/api/projects/${pj.j.project.id}`, { method: "PUT", token: tc, body: { name: "作品B2", slides: [1, 2], ownerId: "hack", rootId: "hackroot" } });
  ok("保存修订保留归属与根 ID", put.j.project.ownerId === carolId && put.j.project.rootId === pendingRoot, put.j);

  console.log(`\n结果：通过 ${pass}，失败 ${fail}`);
} catch (e) {
  console.error("异常:", e.message); fail++;
} finally {
  srv.kill("SIGTERM"); await sleep(300);
  try { rmSync(DATA, { recursive: true, force: true }); } catch {}
}
process.exit(fail ? 1 : 0);
