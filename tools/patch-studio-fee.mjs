/**
 * 补丁：免认领进视频工坊按次扣入场费 + 任务大厅「发布时间」筛选 / 今天新增标记。
 * 每处替换都断言只出现一次，任何一处对不上就整体不写盘（安全）。
 * 用法：node tools/patch-studio-fee.mjs [--check]   --check 只校验不写盘
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHECK = process.argv.includes("--check");

const PATCHES = [
  {
    file: "server/store/users.mjs",
    edits: [[
      'export const DEFAULT_REWARD = 60;     // 交付被采纳的默认奖励\n',
      'export const DEFAULT_REWARD = 60;     // 交付被采纳的默认奖励\n'
      + 'export const STUDIO_ENTRY_FEE = 20;  // 免认领进入视频工坊的按次入场费（有认领中的任务 / 管理员免费）\n',
    ]],
  },
  {
    file: "server/index.mjs",
    edits: [
      [
        'import { createUserStore, DEFAULT_REWARD, FREE_TOPUP, MEMBER_FEE, TOPUP_DAILY_CAP, TOPUP_OPTIONS } from "./store/users.mjs";',
        'import { createUserStore, DEFAULT_REWARD, FREE_TOPUP, MEMBER_FEE, STUDIO_ENTRY_FEE, TOPUP_DAILY_CAP, TOPUP_OPTIONS } from "./store/users.mjs";',
      ],
      [
        'return sendJson(res, 200, { ok: true, data: DATA, types: ASSET_TYPES, memberFee: MEMBER_FEE });',
        'return sendJson(res, 200, { ok: true, data: DATA, types: ASSET_TYPES, memberFee: MEMBER_FEE, studioFee: STUDIO_ENTRY_FEE });',
      ],
      [
        '  if (p === "/api/users" && method === "GET") {\n',
        '  // ---- 免认领进视频工坊：按次扣入场费 ----\n'
        + '  // 有「认领中」的任务或管理员免费；其余每次进入扣 STUDIO_ENTRY_FEE。\n'
        + '  // 余额不足由 users.adjust 抛 402（带 code / credits / need），外层错误处理会透给前端。\n'
        + '  if (p === "/api/studio/enter" && method === "POST") {\n'
        + '    const u = await requireUser(req);\n'
        + '    let reason = "";\n'
        + '    if (u.role === "admin") reason = "admin";\n'
        + '    else {\n'
        + '      const mine = await tasks.list({ scope: "mine", userId: u.id });\n'
        + '      if (mine.some((t) => t.status === "claimed")) reason = "has-claimed-task";\n'
        + '    }\n'
        + '    if (reason) return sendJson(res, 200, { charged: 0, fee: STUDIO_ENTRY_FEE, reason, user: users.pub(u) });\n'
        + '    const { user } = await users.adjust(u.id, -STUDIO_ENTRY_FEE, "studio-entry", "");\n'
        + '    return sendJson(res, 200, { charged: STUDIO_ENTRY_FEE, fee: STUDIO_ENTRY_FEE, reason: "charged", user: users.pub(user) });\n'
        + '  }\n'
        + '\n'
        + '  if (p === "/api/users" && method === "GET") {\n',
      ],
    ],
  },
  {
    file: "src/shell-auth.js",
    edits: [
      [
        '    filters: { q: "", tier: "", tags: [], source: "", sort: "new" },',
        '    filters: { q: "", tier: "", tags: [], source: "", sort: "new", when: "" },',
      ],
      [
        '  function visibleTasks() {\n'
        + '    const f = state.filters;\n'
        + '    const q = f.q.trim().toLowerCase();\n'
        + '    let rows = state.tasks.filter((t) => {\n'
        + '      if (f.tier && String(t.tier || "").toUpperCase() !== f.tier) return false;',
        '  /** 时间筛选（按任务发布时间 createdAt，本地日期）：today=今天发布，3d=最近 3 天 */\n'
        + '  function withinWhen(iso, when) {\n'
        + '    if (!when) return true;\n'
        + '    const t = Date.parse(iso || "");\n'
        + '    if (!Number.isFinite(t)) return false;\n'
        + '    if (when === "today") {\n'
        + '      const now = new Date();\n'
        + '      return t >= new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();\n'
        + '    }\n'
        + '    return t >= Date.now() - 3 * 86400000;\n'
        + '  }\n'
        + '  function isToday(iso) {\n'
        + '    const t = Date.parse(iso || "");\n'
        + '    if (!Number.isFinite(t)) return false;\n'
        + '    const now = new Date();\n'
        + '    return t >= new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();\n'
        + '  }\n'
        + '\n'
        + '  function visibleTasks() {\n'
        + '    const f = state.filters;\n'
        + '    const q = f.q.trim().toLowerCase();\n'
        + '    let rows = state.tasks.filter((t) => {\n'
        + '      if (f.when && !withinWhen(t.createdAt, f.when)) return false;\n'
        + '      if (f.tier && String(t.tier || "").toUpperCase() !== f.tier) return false;',
      ],
      [
        '        <span class="tk-status st-${esc(t.status)}">${esc(statusLabel(t.status))}</span>\n'
        + '        ${t.tier ?',
        '        <span class="tk-status st-${esc(t.status)}">${esc(statusLabel(t.status))}</span>\n'
        + '        ${isToday(t.createdAt) ? \'<span class="badge pine">今天新增</span>\' : ""}\n'
        + '        ${t.tier ?',
      ],
      [
        '    renderFilterOptions();\n    const rows = visibleTasks();',
        '    renderFilterOptions();\n'
        + '    document.querySelectorAll("#tkFltWhen [data-when]").forEach((x) => x.classList.toggle("is-on", x.dataset.when === state.filters.when));\n'
        + '    const rows = visibleTasks();',
      ],
      [
        '    const tags = $("tkFltTags");',
        '    const when = $("tkFltWhen");\n'
        + '    if (when) when.addEventListener("click", (e) => {\n'
        + '      const b = e.target.closest("[data-when]");\n'
        + '      if (!b) return;\n'
        + '      state.filters.when = b.dataset.when;\n'
        + '      renderTasks();\n'
        + '    });\n'
        + '    const tags = $("tkFltTags");',
      ],
      [
        '      state.filters = { q: "", tier: "", tags: [], source: "", sort: "new" };',
        '      state.filters = { q: "", tier: "", tags: [], source: "", sort: "new", when: "" };',
      ],
      [
        '    submitCurrent(projectId) {',
        '    /** 免认领进视频工坊：服务端按次扣入场费（有认领中的任务 / 管理员免费）。余额不足抛 402。 */\n'
        + '    async enterStudio() {\n'
        + '      const r = await api("/api/studio/enter", { method: "POST", body: "{}" });\n'
        + '      if (r && r.user) state.user = r.user;\n'
        + '      renderAccount();\n'
        + '      if (window.RaibbitAuth && window.RaibbitAuth.onChange) window.RaibbitAuth.onChange(state.user);\n'
        + '      return r;\n'
        + '    },\n'
        + '    submitCurrent(projectId) {',
      ],
    ],
  },
  {
    file: "src/shell.html",
    edits: [[
      '        <div class="mk-flt">\n'
      + '          <div class="mk-flt-ttl">话题标签</div>\n'
      + '          <div class="mk-chips" id="tkFltTags"></div>\n'
      + '        </div>',
      '        <div class="mk-flt">\n'
      + '          <div class="mk-flt-ttl">发布时间</div>\n'
      + '          <div class="mk-chips" id="tkFltWhen">\n'
      + '            <button type="button" class="mk-chip is-on" data-when="">全部</button>\n'
      + '            <button type="button" class="mk-chip" data-when="today">今天新增</button>\n'
      + '            <button type="button" class="mk-chip" data-when="3d">最近 3 天</button>\n'
      + '          </div>\n'
      + '        </div>\n'
      + '        <div class="mk-flt">\n'
      + '          <div class="mk-flt-ttl">话题标签</div>\n'
      + '          <div class="mk-chips" id="tkFltTags"></div>\n'
      + '        </div>',
    ]],
  },
  {
    file: "src/shell.js",
    edits: [[
      '  function switchView(v) {\n'
      + '    if (!["pipeline", "onetake", "tasks", "radar", "copy", "video"].includes(v)) v = "tasks";',
      '  /**\n'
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
      + '    }',
    ]],
  },
];

let failed = 0;
const staged = [];
for (const { file, edits } of PATCHES) {
  const path = join(ROOT, file);
  let src = readFileSync(path, "utf8");
  const before = src;
  for (const [oldStr, newStr] of edits) {
    const n = src.split(oldStr).length - 1;
    if (n !== 1) {
      console.error(`✗ ${file}: 锚点出现 ${n} 次（应为 1）\n  ${oldStr.slice(0, 90).replace(/\n/g, "\\n")}`);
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
