// 第 3 轮 e2e（服务器上：xvfb-run -a node e2e-r3.mjs）。新选题「司美格鲁肽减重试验」：检验标题公式泛化、数据卡、跨页数字去重
import { chromium } from "/home/ubuntu/raibbit/node_modules/playwright/index.mjs";

const TEXT = "真有“打一针就瘦”的药？\n《新英格兰医学杂志》发表的一项大型临床试验：近 2000 名肥胖或超重的成年人每周注射一次司美格鲁肽，同时配合饮食和运动干预，68 周后平均减重 14.9%，安慰剂组只有 2.4%；但恶心、腹泻等胃肠道反应更常见，后续研究显示，停药一年后减掉的体重会回升约三分之二。";
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const b = await chromium.launch({ headless: false, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const p = await b.newPage();
const errs = [];
const infos = [];
let warns = 0;
const warnTexts = [];
p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
p.on("console", (m) => {
  const t = m.text();
  if (/去重|dedupe/i.test(t)) infos.push(t.slice(0, 300));
  else if (m.type() === "error" || m.type() === "warning") { warns++; if (warnTexts.length < 3) warnTexts.push(m.type() + ": " + t.slice(0, 200)); }
});
try {
  await p.goto("http://127.0.0.1:8787/?v=" + Date.now(), { waitUntil: "domcontentloaded", timeout: 90000 });
  await p.waitForTimeout(6500);
  await p.evaluate(() => document.querySelector('[data-view="pipeline"]').click());
  await p.waitForTimeout(500);
  await p.evaluate((txt) => {
    document.querySelector("#plInput").value = txt;
    document.querySelector("#plTopic").value = "research";
  }, TEXT);
  await p.evaluate(() => document.querySelector("#plGen").click());
  log("started");
  const deadline = Date.now() + 12 * 60 * 1000;
  let last = "";
  while (Date.now() < deadline) {
    await p.waitForTimeout(8000);
    const s = await p.evaluate(() => JSON.stringify({
      badge: document.querySelector("#plBadge").textContent,
      steps: [...document.querySelectorAll(".pl-step")].map((x) => x.textContent.replace(/\s+/g, " ").trim())
    }));
    if (s !== last) { log("STATE", s); last = s; }
    if (s.includes('"badge":"完成"') || /"badge":"(失败|出错|错误)/.test(s)) break;
  }
  const pages = await p.evaluate(() => window.StudioBridge.getState().slides.map((s) => ({
    tpl: s.raea && s.raea.template, props: s.raea && s.raea.props, src: s.srcName || ""
  })));
  log("TEMPLATES", JSON.stringify(pages));
  const fin = await p.evaluate(() => JSON.stringify({
    badge: document.querySelector("#plBadge").textContent,
    title: document.querySelector("#plDoneTitle").textContent,
    rsi: document.querySelector("#plRsiBadge").textContent
  }));
  log("FINAL", fin);
  log("INFOS", infos.length, JSON.stringify(infos.slice(0, 6)));
  log("ERRS", errs.length, JSON.stringify(errs.slice(0, 3)), "warns=" + warns, JSON.stringify(warnTexts));
} catch (e) {
  log("FATAL", e.message);
} finally {
  await b.close();
}
