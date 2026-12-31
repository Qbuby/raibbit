/** 冒烟测试：线上 guest 页 + 临时实例完整视频权益流程（不碰线上数据） */
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = process.cwd();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log("  ✓ " + name); }
  else { fail++; console.log("  ✗ " + name + (extra !== undefined ? " " + JSON.stringify(extra).slice(0, 300) : "")); }
};

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });

// 1) 线上页面（只读访问，不登录）
try {
  console.log("== 线上页面 ==");
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  await page.goto("http://127.0.0.1:8787/", { waitUntil: "networkidle", timeout: 30000 });
  await page.waitForTimeout(800);
  const title = await page.title();
  ok("标题为 孢子AI(bitboth)", title.includes("孢子AI(bitboth)"), title);
  ok("顶栏品牌为 孢子AI(bitboth)", (await page.locator(".app-title").first().innerText()).includes("孢子AI(bitboth)"));
  ok("收款码已内嵌", await page.evaluate(() => {
    const im = document.getElementById("payQrImg");
    return !!im && im.src.startsWith("data:image/png;base64,") && im.src.length > 1000;
  }));
  ok("视频制作收款弹窗存在", (await page.locator("#modalPay").count()) === 1);
  ok("游客看不到管理员雷达入口", await page.evaluate(() => document.getElementById("radarEntry")?.hidden === true));
  ok("线上页无 JS 报错", errs.length === 0, errs);
  await page.close();
} catch (e) { fail++; console.log("  ✗ 线上页面异常: " + e.message); }

// 2) 临时实例完整流程
const DATA = mkdtempSync(join(tmpdir(), "rb-smoke-"));
const PORT = 39000 + Math.floor(Math.random() * 2000);
const BASE = `http://127.0.0.1:${PORT}`;
const srv = spawn(process.execPath, ["server/index.mjs"], {
  cwd: ROOT,
  env: { ...process.env, RAIBBIT_DATA: DATA, PORT: String(PORT), RAIBBIT_HOST: "127.0.0.1", RAIBBIT_CAN_RECONCILE: "1" },
  stdio: ["ignore", "pipe", "pipe"]
});
let srvErr = "";
srv.stderr.on("data", (d) => { srvErr += d.toString(); });
try {
  console.log("== 临时实例：视频权益全流程 ==");
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE + "/api/health")).ok) break; } catch {}
    await sleep(200);
  }
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errs2 = [];
  page.on("pageerror", (e) => errs2.push(String(e)));
  await page.goto(BASE + "/", { waitUntil: "networkidle", timeout: 30000 });
  await page.waitForTimeout(500);

  const reg = (u) => page.evaluate(async (u) => {
    const r = await fetch("/api/auth/register", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: u, password: "smoke-pass-1234" })
    });
    return r.json();
  }, u);
  const adm = await reg("smoke_admin");
  const usr = await reg("smoke_user");
  ok("注册测试账号成功", !!adm.token && !!usr.token, { adm: !!adm.token, usr: !!usr.token });

  await page.evaluate((t) => { try { localStorage.setItem("raibbit_auth_token", t); } catch (e) {} }, usr.token);
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(600);
  if (await page.locator("#guideNever").isVisible().catch(() => false)) await page.click("#guideNever");
  ok("登录态被前端识别", await page.evaluate(() => window.RaibbitAuth?.user?.()?.username === "smoke_user"));

  const r1 = await page.evaluate(() => window.RaibbitAuth.reserveVideoAccess({}));
  ok("新作品首条免费 trial，rootId 由服务端颁发", r1.kind === "trial" && /^w_[0-9a-f]{20}$/.test(r1.rootId), r1);

  const pj = await page.evaluate(async (rootId) => {
    const r = await window.RaibbitAuth.api("/api/projects", { method: "POST", body: JSON.stringify({ name: "冒烟作品", slides: [1], rootId }) });
    return r.project;
  }, r1.rootId);
  ok("工程绑定 rootId + 归属账号", pj && pj.rootId === r1.rootId && pj.ownerId === usr.user.id, pj);

  const r2 = await page.evaluate((pid) => window.RaibbitAuth.reserveVideoAccess({ projectId: pid }), pj.id);
  ok("同作品重试幂等（仍 trial）", r2.kind === "trial" && r2.rootId === r1.rootId && r2.ticket === r1.ticket, r2);

  const c1 = await page.evaluate((a) => window.RaibbitAuth.concludeVideoAccess({
    rootId: a.rootId, ticket: a.ticket, outcome: "validated_video", terminal: true, activeJobs: 0, hasDeliverable: true
  }), { rootId: r1.rootId, ticket: r1.ticket });
  ok("首条保存确认后 trialState=used", c1.trialState === "used", c1);

  const r3 = await page.evaluate((pid) => window.RaibbitAuth.reserveVideoAccess({ projectId: pid }), pj.id);
  ok("同作品返修免费（revision）", r3.kind === "revision", r3);

  const r4 = await page.evaluate(() => window.RaibbitAuth.reserveVideoAccess({}));
  ok("第二条要求核款 990 分", r4.kind === "payment_required" && r4.amountFen === 990, r4);

  await page.evaluate(() => { window.RaibbitAuth.requireVideoPayment(); });
  await page.waitForTimeout(500);
  const code = (await page.locator("#payOrderCode").innerText()).trim();
  ok("收款弹窗显示订单号", (await page.locator("#modalPay").isVisible()) && code.length > 3, code);
  ok("收款码图片完整加载", await page.evaluate(() => {
    const im = document.getElementById("payQrImg");
    return im.complete && im.naturalWidth > 0;
  }));

  await page.click("#payReport");
  await page.waitForTimeout(600);
  ok("用户自报只提示等待核款", /等待核款/.test(await page.locator("#payMsg").innerText()));
  const info = await page.evaluate(() => window.RaibbitAuth.api("/api/video-access"));
  ok("自报后仍未开通（starter / review）", info.plan === "starter" && info.order?.state === "review", info);
  await page.click("#payClose");
  await page.waitForTimeout(200);

  const rev = await page.evaluate(async ({ admTok, code }) => {
    const r = await fetch(`/api/admin/video-access/${code}/review`, {
      method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + admTok },
      body: JSON.stringify({ decision: "approve", amountFen: 990, matchedCode: code, receipt: "smoke-receipt-001" })
    });
    return { status: r.status, j: await r.json() };
  }, { admTok: adm.token, code });
  ok("管理员核款通过后 unlimited", rev.status === 200 && rev.j?.plan === "unlimited", rev);

  const r5 = await page.evaluate(() => window.RaibbitAuth.reserveVideoAccess({}));
  ok("核款后第二条放行", r5.kind === "unlimited", r5);

  const orders = await page.evaluate(async (t) => {
    const r = await fetch("/api/admin/video-access/orders", { headers: { authorization: "Bearer " + t } });
    return { status: r.status, j: await r.json() };
  }, adm.token);
  ok("核款后台可查订单", orders.status === 200 && (orders.j.items || []).some((x) => x.code === code), orders);

  // 管理员登录后账号弹窗里的核款面板
  await page.evaluate((t) => { localStorage.setItem("raibbit_auth_token", t); }, adm.token);
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(600);
  if (await page.locator("#guideNever").isVisible().catch(() => false)) await page.click("#guideNever");
  await page.click("#acctBtn");
  await page.waitForTimeout(700);
  ok("管理员账号弹窗显示视频核款面板", await page.locator("#acctVaBox").isVisible());
  ok("核款列表显示已开通订单", (await page.locator("#vaOrderList").innerText()).includes(code));
  await page.click("#acctClose");

  ok("导出闸已挂载", await page.evaluate(() => typeof window.__raibbitGuardExport === "function" && typeof window.RaibbitAuth.onVideoExported === "function"));
  ok("功能页无 JS 报错", errs2.length === 0, errs2);
  await page.close();
} catch (e) {
  fail++;
  console.log("  ✗ 临时实例流程异常: " + (e.stack || e.message));
  if (srvErr) console.log("server stderr:", srvErr.slice(0, 600));
} finally {
  srv.kill("SIGTERM");
  await browser.close();
  await sleep(300);
  try { rmSync(DATA, { recursive: true, force: true }); } catch {}
}
console.log(`\n结果：通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
