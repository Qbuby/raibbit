/** 新版工作台冒烟：临时实例 + 真实 API（不碰线上数据） */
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
const DATA = mkdtempSync(join(tmpdir(), "rb-wb-"));
const PORT = 41000 + Math.floor(Math.random() * 2000);
const BASE = `http://127.0.0.1:${PORT}`;
const srv = spawn(process.execPath, ["server/index.mjs"], {
  cwd: ROOT, env: { ...process.env, RAIBBIT_DATA: DATA, PORT: String(PORT), RAIBBIT_HOST: "127.0.0.1", RAIBBIT_CAN_RECONCILE: "1" },
  stdio: ["ignore", "pipe", "pipe"]
});
let srvErr = ""; srv.stderr.on("data", (d) => { srvErr += d.toString(); });
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + "/api/health")).ok) break; } catch {} await sleep(200); }
  const p = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") errs.push("console:" + m.text()); });
  await p.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 30000 });
  await p.waitForTimeout(1300);

  ok("工作台标题", (await p.title()).includes("创作工作台"), await p.title());
  ok("侧栏 logo 已加载", await p.evaluate(() => document.querySelector(".wb-logo")?.naturalWidth > 0));
  ok("首页原型标题与输入框", (await p.locator("#page h1").innerText()).includes("今天，想讲清楚什么") && (await p.locator("#brief").count()) === 1);

  // 注册第一个账号（管理员）
  await p.click('[data-a="login"]');
  await p.waitForTimeout(250);
  await p.click('[data-a="authtab"][data-mode="register"]');
  await p.fill("#wbAuthUser", "wb_admin");
  await p.fill("#wbAuthPass", "pass1234");
  await p.click("#wbAuthSubmit");
  await p.waitForTimeout(900);
  ok("注册后顶部显示账号", (await p.locator("#top").innerText()).includes("wb_admin"));
  ok("权益标签为首条免费", (await p.locator(".licenseBtn").innerText()).includes("首条免费"));

  // 管理员建一条真实任务
  const taskRes = await p.evaluate(async () => {
    const t = localStorage.getItem("raibbit_auth_token");
    const r = await fetch("/api/tasks", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + t }, body: JSON.stringify({ title: "测试任务：脑机接口手写解码", summary: "测试摘要内容", sourceName: "测试源", date: "2026-12-31", topic: "bci", tier: "S", reward: 30, angle: { title: "如何解码手写字母", contrast: "键盘不动字出现", audience: "科技爱好者", risk: "单人实验" } }) });
    return r.json();
  });
  ok("管理员发布测试任务", !!taskRes.task?.id, taskRes);

  await p.click('#nav [data-a="tasks"]');
  await p.waitForTimeout(800);
  ok("选题大厅显示真实任务", (await p.locator("#page").innerText()).includes("测试任务：脑机接口手写解码"));
  ok("任务卡显示角度与奖励", (await p.locator("#page").innerText()).includes("如何解码手写字母") && (await p.locator("#page").innerText()).includes("奖励 30 积分"));
  await p.click('[data-a^="wbclaim:"]');
  await p.waitForTimeout(700);
  ok("认领后任务从大厅消失", !(await p.locator("#page").innerText()).includes("测试任务：脑机接口手写解码"));

  // 注册第二个账号（普通用户）并切换登录
  const reg2 = await p.evaluate(async () => {
    const r = await fetch("/api/auth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "wb_user", password: "pass1234" }) });
    return r.json();
  });
  ok("注册普通用户", !!reg2.token, reg2);
  const userToken = reg2.token;
  await p.evaluate((t) => localStorage.setItem("raibbit_auth_token", t), userToken);
  await p.reload({ waitUntil: "domcontentloaded" });
  await p.waitForTimeout(1000);
  ok("普通用户登录态", (await p.locator("#top").innerText()).includes("wb_user"));

  // 准备：首条已使用 + 一个已保存工程
  const prep = await p.evaluate(async () => {
    const tok = localStorage.getItem("raibbit_auth_token");
    const H = { "content-type": "application/json", authorization: "Bearer " + tok };
    const r1 = await (await fetch("/api/video-access/reserve", { method: "POST", headers: H, body: "{}" })).json();
    await fetch("/api/projects", { method: "POST", headers: H, body: JSON.stringify({ name: "冒烟作品", slides: [1, 2], rootId: r1.rootId }) });
    const c = await (await fetch("/api/video-access/conclude", { method: "POST", headers: H, body: JSON.stringify({ rootId: r1.rootId, ticket: r1.ticket, outcome: "validated_video", terminal: true, activeJobs: 0, hasDeliverable: true }) })).json();
    return { r1, c };
  });
  ok("准备首条已使用状态", prep.c?.trialState === "used", prep);
  await p.reload({ waitUntil: "domcontentloaded" });
  await p.waitForTimeout(1000);
  ok("用户权益标签显示首条可返修", (await p.locator(".licenseBtn").innerText()).includes("首条可返修"));

  // 我的作品显示真实工程
  await p.click('#nav [data-a="works"]');
  await p.waitForTimeout(350);
  ok("我的作品显示真实工程", (await p.locator("#page").innerText()).includes("冒烟作品"));

  // 首页输入自定义选题 → 生成 → 弹出收款码（第二条）
  await p.click('#nav [data-a="home"]');
  await p.waitForTimeout(300);
  await p.fill("#brief", "这是一条新的测试选题，用来验证第二条视频收费拦截。");
  await p.waitForTimeout(150);
  await p.click('[data-a="start"]');
  await p.waitForTimeout(1000);
  ok("第二条被拦截并弹出真实收款码", await p.locator("#pay").evaluate((d) => d.open));
  ok("收款弹窗包含 ¥9.90 与二维码", (await p.locator("#pay").innerText()).includes("¥9.90") && await p.evaluate(() => { const im = document.querySelector("#pay img"); return !!im && im.complete && im.naturalWidth > 0; }));
  const code = await p.evaluate(() => (document.querySelector("#pay .fold")?.innerText || document.querySelector("#pay")?.innerText || "").match(/RB[0-9A-F]+/)?.[0] || "");
  ok("弹窗显示真实订单号", /^RB[0-9A-F]+$/.test(code), code);
  await p.click('[data-a="payreport"]');
  await p.waitForTimeout(700);
  ok("提交后显示等待核款", (await p.locator("#pay").innerText()).includes("等待核款"));
  await p.click('[data-a="payclose"]');

  // 管理员在账号弹窗里核款
  const adm = await p.evaluate(async () => {
    const r = await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "wb_admin", password: "pass1234" }) });
    return r.json();
  });
  await p.evaluate((t) => localStorage.setItem("raibbit_auth_token", t), adm.token);
  await p.reload({ waitUntil: "domcontentloaded" });
  await p.waitForTimeout(1000);
  await p.click('[data-a="acct"]');
  await p.waitForTimeout(900);
  const acctTxt = await p.locator("#wbAcct").innerText();
  ok("管理员账号弹窗显示核款面板", acctTxt.includes("视频核款") && acctTxt.includes(code), acctTxt.slice(0, 200));
  await p.fill("#wbRec-" + code, "wxtest-0001");
  await p.click(`[data-a="vareview:${code}:approve"]`);
  await p.waitForTimeout(900);
  const accessAdmCheck = await p.evaluate(async () => {
    const r = await fetch("/api/admin/video-access/orders", { headers: { authorization: "Bearer " + localStorage.getItem("raibbit_auth_token") } });
    return r.json();
  });
  ok("核款通过后订单变已开通", (accessAdmCheck.items || []).some((o) => o.code === code && o.state === "paid"), accessAdmCheck);

  // 切回普通用户，权益应变为不限条数
  await p.evaluate((t) => localStorage.setItem("raibbit_auth_token", t), userToken);
  await p.reload({ waitUntil: "domcontentloaded" });
  await p.waitForTimeout(1100);
  ok("用户权益标签变为已解锁不限条数", (await p.locator(".licenseBtn").innerText()).includes("已解锁"), await p.locator(".licenseBtn").innerText());

  // 样片预览（编辑器页）
  await p.click('#nav [data-a="home"]');
  await p.waitForTimeout(250);
  await p.click('[data-a="sample"]');
  await p.waitForTimeout(250);
  await p.click('[data-a="start"]');
  await p.waitForTimeout(700);
  ok("论文示例可进入分镜编辑预览", (await p.locator("#editor #film").count()) === 1);
  ok("样片编辑页无演示收费按钮", !(await p.locator("#page").innerText()).includes("模拟制作此条"));

  ok("工作台无 JS 报错", errs.length === 0, errs.slice(0, 3));
  await p.close();
} catch (e) {
  fail++;
  console.log("  ✗ 工作台冒烟异常: " + (e.stack || e.message));
  if (srvErr) console.log("server stderr:", srvErr.slice(0, 500));
} finally {
  srv.kill("SIGTERM");
  await browser.close();
  await sleep(300);
  try { rmSync(DATA, { recursive: true, force: true }); } catch {}
}
console.log(`\n结果：通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
