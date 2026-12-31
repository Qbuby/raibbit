/**
 * 构建「只含本次改动、不含 r4c」的 dist，供部署时使用。
 * 做法：临时把 src/shell.js 换成 r4c 之前的备份，并重新打上「本次所有 shell.js 补丁」→ 构建 → 存产物 → 还原。
 * 重要：shell.js 上任何非 r4c 的改动，都必须登记到下面的 SHELL_PATCHES，否则构建产物里不会有它
 *       （2026-12-20 就因为漏登记「首页直接做视频」绑定，导致线上按钮点了没反应）。
 * 全程不动线上；无论成功失败都会还原 src/shell.js 和 dist。
 * 用法：node tools/build-studio-only.mjs
 */
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SHELL = join(ROOT, "src", "shell.js");
const PRE_R4C = join(ROOT, "tools", "fixtures", "shell.before-r4c.js");
const DIR = join(ROOT, "tools", "fixtures", "studio-fee");
const KEEP = join(DIR, "shell.with-r4c-and-gate.js");
const OUT = join(DIR, "dist.studio-only.html");
const OLD_DIST = join(DIR, "dist-ai-pipeline.before.html");
const DIST = join(ROOT, "dist", "ai-pipeline.html");

const GATE_OLD = '  function switchView(v) {\n'
  + '    if (!["pipeline", "onetake", "tasks", "radar", "copy", "video"].includes(v)) v = "tasks";';
const GATE_NEW = '  /**\n'
  + '   * 视频工坊入场闸：没有认领中的任务时，先让服务端按次扣入场费，扣成功才切视图。\n'
  + '   * 已经在工坊里再点不重复扣（store.view === "video"）；bypass 用于扣费成功后放行。\n'
  + '   */\n'
  + '  const studioGate = { busy: false, bypass: false };\n'
  + '  function enterStudioGate(done) {\n'
  + '    const auth = window.RaibbitAuth;\n'
  + '    if (!auth || !auth.enterStudio) return done();\n'
  + '    if (auth.currentTask && auth.currentTask()) return done();   // 有认领中的任务：免费\n'
  + '    if (auth.isAdmin && auth.isAdmin()) return done();           // 管理员：免费\n'
  + '    if (studioGate.busy) return;\n'
  + '    studioGate.busy = true;\n'
  + '    auth.enterStudio().then((r) => {\n'
  + '      studioGate.busy = false;\n'
  + '      if (r && r.charged) toast(`进入视频工坊已扣 ${r.charged} 积分（余额 ${r.user ? r.user.credits : "-"}）`, "ok");\n'
  + '      studioGate.bypass = true;\n'
  + '      try { done(); } finally { studioGate.bypass = false; }\n'
  + '    }).catch((e) => {\n'
  + '      studioGate.busy = false;\n'
  + '      toast(e.message || "进入视频工坊失败", "err");\n'
  + '    });\n'
  + '  }\n'
  + '\n'
  + '  function switchView(v) {\n'
  + '    if (!["pipeline", "onetake", "tasks", "radar", "copy", "video"].includes(v)) v = "tasks";\n'
  + '    // 真正「进入」视频工坊才计费；余额不足 / 未登录时服务端拒绝，这里不切视图\n'
  + '    if (v === "video" && store.view !== "video" && !studioGate.bypass) {\n'
  + '      enterStudioGate(() => switchView("video"));\n'
  + '      return;\n'
  + '    }';

const GOSTUDIO_OLD = '    $("appBtnLlm").addEventListener("click", () => {';
const GOSTUDIO_NEW = '    // 首页「直接做视频」：不需要认领任务，直接进视频工坊（走入场闸：没任务时按次扣积分）\n'
  + '    const goStudio = $("tkGoStudio");\n'
  + '    if (goStudio) goStudio.addEventListener("click", () => {\n'
  + '      if (store.view === "video") return;\n'
  + '      enterStudioGate(() => switchView("video"));\n'
  + '    });\n'
  + '\n'
  + '    $("appBtnLlm").addEventListener("click", () => {';

/** 本次所有「非 r4c」的 shell.js 补丁：每条都必须登记在这里，否则不会进产物 */
const SHELL_PATCHES = [
  { name: "视频工坊入场闸", old: GATE_OLD, neu: GATE_NEW },
  { name: "首页直接做视频绑定", old: GOSTUDIO_OLD, neu: GOSTUDIO_NEW },
];

const original = readFileSync(SHELL, "utf8");
let restored = false;
function restore() {
  if (restored) return;
  writeFileSync(SHELL, original, "utf8");
  copyFileSync(OLD_DIST, DIST);
  restored = true;
}

try {
  writeFileSync(KEEP, original, "utf8");
  let s = readFileSync(PRE_R4C, "utf8");
  for (const p of SHELL_PATCHES) {
    const n = s.split(p.old).length - 1;
    if (n !== 1) throw new Error(`补丁「${p.name}」的锚点在 r4c 前备份里出现 ${n} 次（应为 1）`);
    s = s.replace(p.old, p.neu);
  }
  writeFileSync(SHELL, s, "utf8");

  const r = spawnSync(process.execPath, ["build.mjs"], { cwd: ROOT, encoding: "utf8" });
  if (r.status !== 0) throw new Error("构建失败：" + String(r.stderr || r.stdout).slice(-600));

  copyFileSync(DIST, OUT);
  const built = readFileSync(OUT, "utf8");
  const count = (k) => built.split(k).length - 1;
  const rep = {
    bytes: built.length,
    studioGate: count("studioGate"),
    enterStudioGate: count("enterStudioGate"),
    goStudio: count("goStudio"),
    tkGoStudio: count("tkGoStudio"),
    tkFltWhen: count("tkFltWhen"),
    pubLabel: count("pubLabel"),
    studioEnter: count("studio/enter"),
    r4cOverlap: count("重合率"),
  };
  console.log("产物检查：" + JSON.stringify(rep));
  if (rep.r4cOverlap !== 0) throw new Error("产物里仍含 r4c 的重合率检测，不能用");
  for (const k of ["studioGate", "enterStudioGate", "goStudio", "tkGoStudio", "tkFltWhen", "pubLabel", "studioEnter"]) {
    if (!rep[k]) throw new Error(`产物缺少「${k}」——检查 SHELL_PATCHES 是否漏登记`);
  }
  console.log("✓ 已生成只含本次改动的 dist：" + OUT);
} catch (e) {
  console.error("✗ " + e.message);
  process.exitCode = 1;
} finally {
  restore();
  const back = readFileSync(SHELL, "utf8");
  console.log(`已还原：src/shell.js 含重合率 ${back.split("重合率").length - 1} 处（应为 4）、goStudio ${back.split("goStudio").length - 1} 处`);
}
