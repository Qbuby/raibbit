/**
 * 补丁（2026-12-20 用户三项要求）：
 *  1) 雷达：把「每天只跑一次」的锁改成「当日额度」——手动运行不再挡住当天的定时任务。
 *  2) 未登录时弹出登录弹窗（任何需要登录的接口返回 401 时），而不是只弹一句提示。
 *  3) 新手引导：首次进入自动展示，可「不再提示」，右侧常驻入口随时重新打开。
 * 每处替换断言只出现一次；对不上就整体不写盘。
 * 用法：node tools/patch-ux3.mjs [--check]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHECK = process.argv.includes("--check");

const GUIDE_HTML = `<!-- ==================== 新手引导（可「不再提示」，右侧常驻入口） ==================== -->
<div id="modalGuide" class="fixed inset-0 z-50 hidden items-center justify-center bg-black/75 backdrop-blur-sm p-4">
  <div class="as-panel" style="max-width:560px;">
    <div class="as-head">
      <div class="as-title">使用引导</div>
      <button type="button" id="guideClose" class="btn btn-xs">✕</button>
    </div>
    <div class="as-note" style="margin-bottom:10px;">照着做，几分钟就能出第一条视频。</div>
    <ol class="guide-steps">
      <li><b>注册 / 登录</b>：右上角点「登录」。第一个注册的账号自动成为管理员，注册即送 120 积分。</li>
      <li><b>加入联盟</b>：第一次认领任务时会自动扣 100 积分入盟，之后认领不再扣费。入盟后才能看到爆料摘要和角度细节。</li>
      <li><b>认领任务 → 出片</b>：在任务大厅挑一条，点「⚡ 直接生成视频」走极简流水线；想精修就点「高级编辑」进文案 / 视频工坊。</li>
      <li><b>不想认领也能做</b>：点任务大厅右上角「🎬 直接做视频」，每次进入扣 20 积分（手上有认领中的任务时免费）。</li>
      <li><b>提交交付 → 拿奖励</b>：做完在审核台点「提交交付」，管理员采纳后发放奖励积分。</li>
      <li><b>积分不够</b>：内测期可在账号弹窗里每天免费充值；也可以多交付任务赚奖励。</li>
    </ol>
    <div class="flex-row" style="margin-top:14px;">
      <button type="button" id="guideNever" class="btn btn-xs">不再提示</button>
      <button type="button" id="guideOk" class="btn btn-gold btn-sm" style="flex:1;">我知道了</button>
    </div>
  </div>
</div>
<button type="button" id="guideTab" class="guide-tab" title="打开使用引导">使用引导</button>

`;

const GUIDE_CSS = `body:not(.advanced-mode) #advancedSteps { display: none !important; }

/* 新手引导：右侧常驻入口 + 步骤排版 */
.guide-tab {
  position: fixed; right: 0; top: 50%; transform: translateY(-50%); z-index: 40;
  writing-mode: vertical-rl; letter-spacing: 3px; padding: 16px 9px;
  font-size: 12px; font-weight: 700; color: #f4f4f5; cursor: pointer;
  background: rgba(20, 20, 24, 0.94); border: 1px solid var(--border-hi); border-right: none;
  border-radius: 10px 0 0 10px; box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45);
}
.guide-tab:hover { background: rgba(44, 44, 52, 0.98); }
.guide-steps { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 9px; }
.guide-steps li { font-size: 13px; line-height: 1.6; color: #d4d4d8; }
.guide-steps li b { color: #f4f4f5; }
`;

const GUIDE_JS = `  /* ---------------------------------------------------------------- 新手引导 */
  const LS_GUIDE = "raibbit_guide_dismissed";
  const SS_LOGIN_PROMPTED = "raibbit_login_prompted";
  let guidePendingLogin = false;

  function openGuide() {
    const m = $("modalGuide");
    if (!m) return;
    m.classList.remove("hidden"); m.classList.add("flex");
  }
  function closeGuide() {
    const m = $("modalGuide");
    if (!m) return;
    m.classList.add("hidden"); m.classList.remove("flex");
    if (guidePendingLogin) { guidePendingLogin = false; maybePromptLogin(); }
  }
  /** 未登录时主动弹一次登录框（每个会话只弹一次，避免反复打扰） */
  function maybePromptLogin() {
    if (state.user) return;
    let prompted = false;
    try { prompted = sessionStorage.getItem(SS_LOGIN_PROMPTED) === "1"; } catch (e) { /* 隐私模式 */ }
    if (prompted) return;
    try { sessionStorage.setItem(SS_LOGIN_PROMPTED, "1"); } catch (e) { /* 隐私模式 */ }
    openAuth("login");
  }
  function bindGuide() {
    const tab = $("guideTab"), close = $("guideClose"), ok = $("guideOk"), never = $("guideNever"), m = $("modalGuide");
    if (tab) tab.addEventListener("click", openGuide);
    if (close) close.addEventListener("click", closeGuide);
    if (ok) ok.addEventListener("click", closeGuide);
    if (never) never.addEventListener("click", () => {
      try { localStorage.setItem(LS_GUIDE, "1"); } catch (e) { /* 隐私模式 */ }
      closeGuide();
    });
    if (m) m.addEventListener("click", (e) => { if (e.target === m) closeGuide(); });
  }

  async function boot() {`;

const PATCHES = [
  {
    file: "tools/radar-daily.mjs",
    edits: [
      [
        'const MAX_DAYS = Math.max(DAYS, Number(process.env.RADAR_MAX_DAYS) || 14);',
        'const MAX_DAYS = Math.max(DAYS, Number(process.env.RADAR_MAX_DAYS) || 14);\n'
        + '/** 当日额度：同一天最多发布这么多条爆料（默认 16）。手动运行和定时任务共用额度，定时任务不会被手动运行挡住 */\n'
        + 'const DAILY_CAP = Math.max(MAX_TIPS, Number(process.env.RADAR_DAILY_CAP) || 16);',
      ],
      [
        '  // 每日锁：同一天最多发布一次，防止手动触发 / timer 重跑导致任务暴涨\n'
        + '  if (!DRY && !FORCE) {\n'
        + '    try {\n'
        + '      const st = JSON.parse(await readFile(STATE_FILE, "utf8"));\n'
        + '      if (st.lastRunDate === today) {\n'
        + '        log("今天已发布过（" + today + "），跳过。用 --force 可强制。");\n'
        + '        await flushLog();\n'
        + '        return;\n'
        + '      }\n'
        + '    } catch {}\n'
        + '  }',
        '  // 当日额度：不再用「每天只跑一次」的锁——那样手动跑一次会把当天的定时任务挡掉，导致当天不再新增。\n'
        + '  // 改为全天累计不超过 DAILY_CAP 条爆料；--force 可无视额度。\n'
        + '  let st = {};\n'
        + '  try { st = JSON.parse(await readFile(STATE_FILE, "utf8")); } catch {}\n'
        + '  const tipsToday = st.date === today ? Number(st.tipsToday) || 0 : 0;\n'
        + '  const remain = FORCE ? MAX_TIPS : Math.min(MAX_TIPS, DAILY_CAP - tipsToday);\n'
        + '  if (remain <= 0) {\n'
        + '    log("今天已发布 " + tipsToday + " 条，已达当日额度 " + DAILY_CAP + " 条，跳过。");\n'
        + '    await flushLog();\n'
        + '    return;\n'
        + '  }\n'
        + '  if (tipsToday) log("今天已发布 " + tipsToday + " 条，本次最多再发 " + remain + " 条（当日额度 " + DAILY_CAP + "）");',
      ],
      [
        '    if (fresh.length >= MAX_TIPS) break;',
        '    if (fresh.length >= remain) break;',
      ],
      [
        '  // 只有真的发布了任务才锁住当天：一无所获（网络/模型故障）时不锁，方便补跑，保证「每天新增」不会断档\n'
        + '  if (created > 0) {\n'
        + '    try {\n'
        + '      await mkdir(dirname(STATE_FILE), { recursive: true });\n'
        + '      await writeFile(STATE_FILE, JSON.stringify({ lastRunDate: today, tips: fresh.length, created, at: new Date().toISOString() }, null, 2), "utf8");\n'
        + '    } catch (e) {\n'
        + '      log("写状态文件失败（不影响已发布任务）", e.message);\n'
        + '    }\n'
        + '  } else {\n'
        + '    log("今天没有发布任何任务，不锁当天，可稍后补跑（node tools/radar-daily.mjs）");\n'
        + '  }',
        '  // 只有真的发布了任务才累计当日额度：一无所获（网络/模型故障）时不记账，方便补跑\n'
        + '  if (created > 0) {\n'
        + '    try {\n'
        + '      await mkdir(dirname(STATE_FILE), { recursive: true });\n'
        + '      await writeFile(STATE_FILE, JSON.stringify({\n'
        + '        date: today, tipsToday: tipsToday + fresh.length, runs: (st.date === today ? Number(st.runs) || 0 : 0) + 1,\n'
        + '        created, at: new Date().toISOString()\n'
        + '      }, null, 2), "utf8");\n'
        + '    } catch (e) {\n'
        + '      log("写状态文件失败（不影响已发布任务）", e.message);\n'
        + '    }\n'
        + '  } else {\n'
        + '    log("本次没有发布任何任务，可稍后补跑（node tools/radar-daily.mjs）");\n'
        + '  }',
      ],
    ],
  },
  {
    file: "src/shell.html",
    edits: [[
      '<div id="modalAuth" class="fixed inset-0 z-50 hidden items-center justify-center bg-black/75 backdrop-blur-sm p-4">',
      GUIDE_HTML + '<div id="modalAuth" class="fixed inset-0 z-50 hidden items-center justify-center bg-black/75 backdrop-blur-sm p-4">',
    ]],
  },
  {
    file: "src/theme-flow.css",
    edits: [[
      'body:not(.advanced-mode) #advancedSteps { display: none !important; }',
      GUIDE_CSS.trimEnd(),
    ]],
  },
  {
    file: "src/shell-auth.js",
    edits: [
      [
        '    if (!r.ok) {\n'
        + '      const e = new Error(j.error || `HTTP ${r.status}`);\n'
        + '      Object.assign(e, j, { status: r.status });\n'
        + '      throw e;\n'
        + '    }',
        '    if (!r.ok) {\n'
        + '      const e = new Error(j.error || `HTTP ${r.status}`);\n'
        + '      Object.assign(e, j, { status: r.status });\n'
        + '      // 未登录：直接弹登录框，而不是只提示一句\n'
        + '      if (r.status === 401 && j.code === "not-logged-in") openAuth("login");\n'
        + '      throw e;\n'
        + '    }',
      ],
      [
        '  async function boot() {',
        GUIDE_JS.trimEnd(),
      ],
      [
        '    try { state.token = localStorage.getItem(LS_TOKEN) || ""; } catch (e) { state.token = ""; }\n'
        + '    bind();',
        '    try { state.token = localStorage.getItem(LS_TOKEN) || ""; } catch (e) { state.token = ""; }\n'
        + '    bind();\n'
        + '    bindGuide();',
      ],
    ],
  },
];

// 引导：boot 末尾加「首次进入自动展示 / 未登录弹登录框」
PATCHES[3].edits.push([
  '    await refreshAll();\n  }\n\n  if (document.readyState === "loading")',
  '    await refreshAll();\n'
  + '    // 首次进入自动展示引导；已「不再提示」则不展示，但右侧常驻入口一直在\n'
  + '    let guideDismissed = false;\n'
  + '    try { guideDismissed = localStorage.getItem(LS_GUIDE) === "1"; } catch (e) { /* 隐私模式 */ }\n'
  + '    if (!guideDismissed) { openGuide(); guidePendingLogin = true; } else { maybePromptLogin(); }\n'
  + '  }\n\n  if (document.readyState === "loading")',
]);

let failed = 0;
const staged = [];
for (const { file, edits } of PATCHES) {
  const path = join(ROOT, file);
  let src = readFileSync(path, "utf8");
  const before = src;
  for (const [oldStr, newStr] of edits) {
    const n = src.split(oldStr).length - 1;
    if (n !== 1) {
      console.error(`✗ ${file}: 锚点出现 ${n} 次（应为 1）\n  ${oldStr.slice(0, 100).replace(/\n/g, "\\n")}`);
      failed++;
      continue;
    }
    src = src.replace(oldStr, newStr);
  }
  if (src !== before) staged.push({ path, file, src });
}

if (failed) {
  console.error(`\n共 ${failed} 处锚点对不上，未写任何文件。`);
  process.exit(1);
}
if (CHECK) {
  console.log(`✓ 全部锚点校验通过（${staged.length} 个文件待改）。--check 模式未写盘。`);
  process.exit(0);
}
for (const s of staged) {
  writeFileSync(s.path, s.src, "utf8");
  console.log(`✓ 已写入 ${s.file}`);
}
console.log("补丁完成。");
