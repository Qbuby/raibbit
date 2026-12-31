/** 端到端：工作台输入选题 → 内嵌旧版流水线 → 真实模型/动画/封面/保存（临时实例） */
import { chromium } from "playwright";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = process.cwd();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log("  ✓ " + name); }
  else { fail++; console.log("  ✗ " + name + (extra !== undefined ? " " + JSON.stringify(extra).slice(0, 300) : "")); }
};

// 从 /etc/raibbit.env 读取 AI 配置（不在输出中打印 key）
const envTxt = execFileSync("sudo", ["-n", "cat", "/etc/raibbit.env"], { encoding: "utf8" });
const aiEnv = {};
for (const line of envTxt.split(/\r?\n/)) {
  const m = /^(RAIBBIT_AI_[A-Z_]+)=(.*)$/.exec(line.trim());
  if (m) aiEnv[m[1]] = m[2];
}

const DATA = mkdtempSync(join(tmpdir(), "rb-gen-"));
const PORT = 42000 + Math.floor(Math.random() * 2000);
const BASE = `http://127.0.0.1:${PORT}`;
const srv = spawn(process.execPath, ["server/index.mjs"], {
  cwd: ROOT,
  env: { ...process.env, ...aiEnv, RAIBBIT_DATA: DATA, PORT: String(PORT), RAIBBIT_HOST: "127.0.0.1", RAIBBIT_CAN_RECONCILE: "1" },
  stdio: ["ignore", "pipe", "pipe"]
});
let srvErr = ""; srv.stderr.on("data", (d) => { srvErr += d.toString(); });
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + "/api/health")).ok) break; } catch {} await sleep(200); }
  const p = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 30000 });
  await p.waitForTimeout(1200);
  // 注册并登录
  const reg = await p.evaluate(async () => {
    const r = await fetch("/api/auth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "gen_user", password: "pass1234" }) });
    return r.json();
  });
  await p.evaluate((t) => localStorage.setItem("raibbit_auth_token", t), reg.token);
  await p.reload({ waitUntil: "domcontentloaded" });
  await p.waitForTimeout(1200);
  ok("工作台登录成功", (await p.locator("#top").innerText()).includes("gen_user"));

  // 输入选题 → 生成视频（打开内嵌真实流水线）
  await p.fill("#brief", "2026年一项研究用眼底照片预测年龄，在 UK Biobank 验证集上的平均绝对误差为 3.26 岁。请围绕这项研究做一条科普短视频。");
  await p.waitForTimeout(200);
  await p.click('[data-a="start"]');
  await p.waitForTimeout(1500);
  const frameEl = await p.waitForSelector("#wbFrameIframe", { timeout: 15000 });
  const frame = await frameEl.contentFrame();
  ok("制作台 iframe 已打开", !!frame);
  await frame.waitForTimeout(1500);

  // 轮询流水线状态直到完成/出错（最多 540 秒）
  let badge = "", doneShown = false, logTxt = "";
  const t0 = Date.now();
  while (Date.now() - t0 < 560000) {
    const st = await frame.evaluate(() => ({
      badge: document.getElementById("plBadge")?.textContent || "",
      done: !document.getElementById("plDoneCard")?.hidden,
      log: document.getElementById("plLog")?.innerText || "",
      running: document.getElementById("plGen")?.disabled || false
    })).catch(() => null);
    if (st) {
      badge = st.badge; doneShown = st.done; logTxt = st.log;
      if (doneShown || /出错/.test(badge) || (!st.running && badge && badge !== "进行中")) break;
    }
    await sleep(1500);
  }
  console.log("  pipeline badge:", badge, "doneShown:", doneShown, "elapsed:", Math.round((Date.now() - t0) / 1000) + "s", "log:", logTxt.slice(0, 160));
  ok("真实流水线生成完成（无出错）", doneShown && !/出错/.test(badge), { badge, logTxt });
  const data = await p.evaluate(async () => {
    const t = localStorage.getItem("raibbit_auth_token");
    const h = { authorization: "Bearer " + t };
    const pr = await (await fetch("/api/projects", { headers: h })).json();
    const va = await (await fetch("/api/video-access", { headers: h })).json();
    return { projects: pr.items || [], va };
  });
  ok("生成后工程已保存", data.projects.length >= 1 && (data.projects[0].slides || 0) >= 3, data.projects.slice(0, 1));
  ok("首条试用记为已使用", data.va.trialState === "used", data.va);
  ok("全程无 JS 报错", errs.length === 0, errs.slice(0, 3));
  await p.close();
} catch (e) {
  fail++;
  console.log("  ✗ E2E 异常: " + (e.stack || e.message));
  if (srvErr) console.log("server stderr:", srvErr.slice(0, 800));
} finally {
  srv.kill("SIGTERM");
  await browser.close();
  await sleep(300);
  try { rmSync(DATA, { recursive: true, force: true }); } catch {}
}
console.log(`\n结果：通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
