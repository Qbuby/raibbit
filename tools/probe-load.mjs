import { chromium } from "/home/ubuntu/raibbit/node_modules/playwright/index.mjs";
// 诊断用，不改线上：e2e 打开页面 30 秒等不到 DOMContentLoaded，是外部资源拖住，还是页面脚本卡住
const T0 = Date.now();
async function run(label, blockExternal, dclMs) {
  const b = await chromium.launch({ headless: false, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const p = await b.newPage();
  const start = Date.now();
  const sec = () => ((Date.now() - start) / 1000).toFixed(1) + "s";
  const hostOf = (u) => { try { return new URL(u).host; } catch { return String(u).slice(0, 40); } };
  const local = (u) => hostOf(u).startsWith("127.0.0.1");
  const pending = new Map();
  const hosts = {};
  let errs = 0;
  const settle = (r, err) => {
    const t = pending.get(r);
    pending.delete(r);
    if (local(r.url())) return;
    const h = hostOf(r.url());
    const st = (hosts[h] = hosts[h] || { n: 0, fail: 0, max: 0, err: "" });
    st.n++;
    st.max = Math.max(st.max, (Date.now() - (t || start)) / 1000);
    if (err) { st.fail++; st.err = err; }
  };
  if (blockExternal) await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  p.on("request", (r) => pending.set(r, Date.now()));
  p.on("requestfinished", (r) => settle(r, ""));
  p.on("requestfailed", (r) => settle(r, (r.failure() || {}).errorText || "failed"));
  p.on("pageerror", (e) => { if (++errs <= 2) console.log(label, "pageerror", sec(), String(e).slice(0, 120)); });
  let dcl = "";
  try {
    await p.goto("http://127.0.0.1:8787/?v=" + Date.now(), { waitUntil: "commit", timeout: 20000 });
    await p.waitForLoadState("domcontentloaded", { timeout: dclMs });
    dcl = sec();
    await p.waitForLoadState("load", { timeout: 10000 }).then(() => console.log(label, "DCL", dcl, "load", sec()), () => console.log(label, "DCL", dcl, "load>10s"));
  } catch (e) {
    const rs = await Promise.race([
      p.evaluate(() => document.readyState).catch((x) => "err " + String(x).slice(0, 40)),
      new Promise((r) => setTimeout(() => r("eval-timeout(页面脚本卡住?)"), 3000)),
    ]);
    console.log(label, "DCL_TIMEOUT", sec(), "readyState=" + rs);
  }
  for (const [h, st] of Object.entries(hosts)) console.log(label, "host", h, "n=" + st.n, "fail=" + st.fail, "max=" + st.max.toFixed(1) + "s", st.err);
  for (const [r, t] of pending) if (!local(r.url())) console.log(label, "PENDING", ((Date.now() - t) / 1000).toFixed(1) + "s", r.url().slice(0, 90));
  const tw = Object.entries(hosts).filter(([h]) => h.includes("tailwindcss"));
  const twFlag = blockExternal ? "-" : !tw.length ? "none" : tw.every(([, st]) => st.fail === 0) ? "ok" : "fail";
  await b.close().catch(() => {});
  return { dcl: dcl || "timeout", tw: twFlag };
}
const A = await run("[open]", false, 50000);
const Z = await run("[block]", true, 20000);
console.log("PROBE_DONE open=" + A.dcl + " tw=" + A.tw + " block=" + Z.dcl + " total=" + ((Date.now() - T0) / 1000).toFixed(0) + "s");
