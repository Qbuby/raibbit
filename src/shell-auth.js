/* 账号 · 积分 · 联盟勋章 · 任务大厅（一级页面）。
   门禁的真相在服务端：/api/tasks 对未入盟的会话根本不下发 summary / angle 字段，
   这里只负责把服务端给的按状态渲染，并处理登录 / 认领 / 提交 / 审核 / 发布。 */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const RADAR_ENABLED = false; // 爆料雷达暂时隐藏；改回 true 恢复入口

  const state = {
    token: "", user: null,
    scope: "market",            // market | mine | review
    tasks: [],                  // 当前 scope 的任务
    current: null,              // 详情面板选中的任务（完整对象）
    currentTaskId: "",
    full: false, memberFee: 100, mode: "login", access: null,
    filters: { q: "", tier: "", topic: "", tags: [], source: "", sort: "new", when: "" },
    allTags: [], allSources: []
  };

  /* ---------------------------------------------------------------- 请求 */
  async function api(path, opts = {}) {
    const headers = Object.assign({ "content-type": "application/json" }, opts.headers || {});
    if (state.token) headers.authorization = "Bearer " + state.token;
    const r = await fetch(path, { ...opts, headers });
    let j = {};
    try { j = await r.json(); } catch (e) { /* 非 JSON */ }
    if (!r.ok) {
      const e = new Error(j.error || `HTTP ${r.status}`);
      Object.assign(e, j, { status: r.status });
      // 未登录：直接弹登录框，而不是只提示一句
      if (r.status === 401 && j.code === "not-logged-in") openAuth("login");
      throw e;
    }
    return j;
  }

  function toast(msg, type) {
    if (window.StudioBridge && window.StudioBridge.toast) window.StudioBridge.toast(msg, type);
  }

  /* ---------------------------------------------------------------- 登录 / 注册 */
  function openAuth(mode) {
    state.mode = mode || "login";
    document.querySelectorAll("[data-authmode]").forEach((b) => b.classList.toggle("is-on", b.dataset.authmode === state.mode));
    $("authSubmit").textContent = state.mode === "login" ? "登录" : "注册";
    $("authNote").textContent = state.mode === "login"
      ? "登录后就能看到自己的积分和联盟勋章。"
      : "第一个注册的账号自动成为管理员。注册即送启动积分，够入盟。";
    $("authMsg").hidden = true;
    const m = $("modalAuth");
    m.classList.remove("hidden"); m.classList.add("flex");
    setTimeout(() => $("authUser").focus(), 30);
  }
  function closeAuth() {
    const m = $("modalAuth");
    m.classList.add("hidden"); m.classList.remove("flex");
  }

  async function submitAuth() {
    const username = $("authUser").value.trim();
    const password = $("authPass").value;
    const msg = $("authMsg");
    if (!username || password.length < 6) {
      msg.hidden = false; msg.className = "cw-status err";
      msg.textContent = "用户名要填，密码至少 6 位";
      return;
    }
    $("authSubmit").disabled = true;
    try {
      const r = await api(`/api/auth/${state.mode}`, { method: "POST", body: JSON.stringify({ username, password }) });
      state.token = r.token;
      state.user = r.user;
      try { localStorage.setItem(LS_TOKEN, r.token); } catch (e) { /* 隐私模式 */ }
      $("authPass").value = "";
      closeAuth();
      await refreshAll();
      toast(state.mode === "login" ? `欢迎回来，${r.user.username}` : `注册成功，${r.user.username}`, "ok");
    } catch (e) {
      msg.hidden = false; msg.className = "cw-status err";
      msg.textContent = e.message || "登录失败";
    } finally {
      $("authSubmit").disabled = false;
    }
  }

  function logout() {
    state.token = ""; state.user = null; state.current = null; state.currentTaskId = "";
    try { localStorage.removeItem(LS_TOKEN); } catch (e) { /* 忽略 */ }
    api("/api/auth/logout", { method: "POST" }).catch(() => {});
    closeAcct();
    if (state.scope !== "market") state.scope = "market";
    refreshAll();
    toast("已退出登录", "info");
  }

  /* ---------------------------------------------------------------- 顶栏：积分 + 勋章 + 层级 */
  function renderAccount() {
    const u = state.user;
    const canRadar = RADAR_ENABLED && Boolean(u && (u.role === "admin" || state.access?.plan === "unlimited"));
    $("radarEntry").hidden = !canRadar;
    const box = $("acctBox"), login = $("acctLogin");
    if (!box || !login) return;
    if (!u) {
      box.hidden = true; login.hidden = false;
      $("appStepRadar").hidden = true;
      return;
    }
    box.hidden = false; login.hidden = true;
    $("acctCredits").textContent = `${u.credits} 积分`;
    const medal = $("acctMedal");
    const member = Boolean(u.isMember || u.role === "admin");
    medal.className = "acct-medal" + (member ? " is-member" : "");
    medal.textContent = member ? "◆ 联盟成员" : "未入盟";
    medal.title = member
      ? `联盟成员（${u.role === "admin" ? "管理员" : "成员"}）`
      : `入盟需要 ${state.memberFee} 积分，现有 ${u.credits}`;
    // 爆料雷达付费解锁后可见（管理员同样可用）
    $("appStepRadar").hidden = !canRadar;
  }

  /** 一级含「任务大厅」与管理员雷达。二级才出现面包屑 + 工作区步骤 + 工具按钮。
      view 省略时读当前激活的视图（shell.js 的 switchView 会传进来）。 */
  function renderLevel(view) {
    const active = view || (document.querySelector(".app-view.active") || {}).id || "view-tasks";
    const showWork = active !== "view-tasks";
    const steps = $("appSteps"), wk = $("wkNav"), tools = $("wkTools");
    if (steps) steps.hidden = showWork;
    if (wk) wk.hidden = !showWork;
    if (tools) tools.hidden = !showWork;
    const name = $("wkTaskName");
    if (name) {
      const t = (state.current && state.current.id === state.currentTaskId ? state.current : null)
        || state.tasks.find((x) => x.id === state.currentTaskId) || null;
      name.textContent = t ? (t.angleTitle ? `${t.title} · ${t.angleTitle}` : t.title) : "未认领任务";
      name.title = name.textContent;
    }
  }

  /* ---------------------------------------------------------------- 筛选与排序 */
  /** 时间筛选（按任务发布时间 createdAt，本地日期）：today=今天发布，3d=最近 3 天 */
  function withinWhen(iso, when) {
    if (!when) return true;
    const t = Date.parse(iso || "");
    if (!Number.isFinite(t)) return false;
    if (when === "today") {
      const now = new Date();
      return t >= new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    }
    return t >= Date.now() - 3 * 86400000;
  }
  /** 任务发布到大厅的时间：今天/昨天显示到分钟，更早显示日期——让「每天新增」一眼可见 */
  function pubLabel(iso) {
    const t = Date.parse(iso || "");
    if (!Number.isFinite(t)) return "";
    const d = new Date(t), now = new Date();
    const dayStart = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((dayStart(now) - dayStart(d)) / 86400000);
    const hm = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    if (diff === 0) return `今天 ${hm} 发布`;
    if (diff === 1) return `昨天 ${hm} 发布`;
    return `${d.getMonth() + 1}月${d.getDate()}日 发布`;
  }
  function isToday(iso) {
    const t = Date.parse(iso || "");
    if (!Number.isFinite(t)) return false;
    const now = new Date();
    return t >= new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  }

  function visibleTasks() {
    const f = state.filters;
    const q = f.q.trim().toLowerCase();
    let rows = state.tasks.filter((t) => {
      if (f.when && !withinWhen(t.createdAt, f.when)) return false;
      if (f.topic && (t.topic || "life") !== f.topic) return false;
      if (f.tier && String(t.tier || "").toUpperCase() !== f.tier) return false;
      if (f.source && (t.sourceName || "") !== f.source) return false;
      if (f.tags.length && !f.tags.every((tag) => (t.tags || []).includes(tag))) return false;
      if (q) {
        const hay = `${t.title} ${t.angleTitle} ${t.sourceName} ${(t.tags || []).join(" ")} ${t.topic === "bci" ? "脑机接口 bci" : "生命科学"}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (f.sort === "reward") rows.sort((a, b) => (b.reward || 0) - (a.reward || 0));
    else if (f.sort === "score") rows.sort((a, b) => (b.score || 0) - (a.score || 0));
    else rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return rows;
  }

  function renderFilterOptions() {
    const tagBox = $("tkFltTags"), srcBox = $("tkFltSources");
    if (!tagBox || !srcBox) return;
    const tags = new Set(), sources = new Set();
    state.tasks.forEach((t) => {
      (t.tags || []).forEach((x) => tags.add(x));
      if (t.sourceName) sources.add(t.sourceName);
    });
    state.allTags = [...tags].slice(0, 12);
    state.allSources = [...sources].slice(0, 10);
    const chip = (val, on, attr) => `<button type="button" class="mk-chip ${on ? "is-on" : ""}" ${attr}="${esc(val)}">${esc(val)}</button>`;
    tagBox.innerHTML = state.allTags.length
      ? state.allTags.map((x) => chip(x, state.filters.tags.includes(x), "data-tag")).join("")
      : '<span class="mk-none">暂无标签</span>';
    srcBox.innerHTML = state.allSources.length
      ? `<button type="button" class="mk-chip ${!state.filters.source ? "is-on" : ""}" data-source="">全部</button>` +
        state.allSources.map((x) => chip(x, state.filters.source === x, "data-source")).join("")
      : '<span class="mk-none">暂无信源</span>';
  }

  /* ---------------------------------------------------------------- 任务卡 + 详情面板 */
  function statusLabel(s) {
    return { open: "待认领", claimed: "制作中", submitted: "待审核", approved: "已采纳", rejected: "未通过" }[s] || s;
  }

  function cardHtml(t) {
    const sel = state.current && state.current.id === t.id;
    const mine = state.user && t.claimedBy === state.user.id;
    return `<div class="mk-card ${sel ? "is-sel" : ""} ${mine ? "is-mine" : ""}" data-tk="${esc(t.id)}">
      <div class="mk-card-top">
        <span class="tk-status st-${esc(t.status)}">${esc(statusLabel(t.status))}</span>
        ${isToday(t.createdAt) ? '<span class="badge pine">今天新增</span>' : ""}
        ${t.topic === "bci" ? '<span class="badge gold">脑机接口</span>' : '<span class="badge pine">生命科学</span>'}
        ${t.tier ? `<span class="badge pine">${esc(t.tier)} 级 · ${esc(t.score)}</span>` : ""}
        <span class="tk-meta">${esc(t.sourceName || "未标注信源")} · ${esc(t.date || "")}</span>
        ${pubLabel(t.createdAt) ? `<span class="tk-meta">${esc(pubLabel(t.createdAt))}</span>` : ""}
        ${t.reward ? `<span class="tk-reward">奖励 ${esc(t.reward)} 积分</span>` : ""}
      </div>
      <div class="mk-card-title">${esc(t.title)}</div>
      ${t.angleTitle ? `<div class="mk-card-angle">角度：${esc(t.angleTitle)}</div>` : ""}
      ${(t.tags || []).length ? `<div class="mk-card-tags">${t.tags.map((x) => `<span class="mk-tag">${esc(x)}</span>`).join("")}</div>` : ""}
      ${t.locked ? '<div class="mk-card-locked">入盟后可见爆料摘要与角度细节</div>' : ""}
    </div>`;
  }

  function renderTasks() {
    const list = $("tkList");
    if (!list) return;
    const u = state.user;
    document.querySelectorAll("[data-tkscope]").forEach((b) => b.classList.toggle("is-on", b.dataset.tkscope === state.scope));
    const tabRev = $("tkTabReview");
    if (tabRev) tabRev.hidden = !(u && u.role === "admin");
    $("tkJoinCard").hidden = !u || u.isMember || u.role === "admin";
    $("tkFeeBadge").textContent = `${state.memberFee} 积分`;
    $("tkFeeText").textContent = String(state.memberFee);
    $("tkAdminCard").hidden = !(u && u.role === "admin");

    renderFilterOptions();
    document.querySelectorAll("#tkFltWhen [data-when]").forEach((x) => x.classList.toggle("is-on", x.dataset.when === state.filters.when));
    document.querySelectorAll("#tkFltTopic [data-topic]").forEach((x) => x.classList.toggle("is-on", x.dataset.topic === state.filters.topic));
    const rows = visibleTasks();
    const todayNew = state.tasks.filter((t) => isToday(t.createdAt)).length;
    $("tkCount").textContent = `${state.tasks.length} 个任务${todayNew ? ` · 今天新增 ${todayNew} 个` : ""}`;
    $("tkResultCount").textContent = `${rows.length} 个结果`;

    const emptyText = state.scope === "mine"
      ? "你还没有认领任务。去「可认领任务」挑一个。"
      : state.scope === "review"
        ? "没有待审核的交付。"
        : state.tasks.length ? "没有符合筛选条件的任务，点「重置」看看全部。" : "还没有任务。管理员发布后就会出现在这里。";
    list.innerHTML = rows.length ? rows.map(cardHtml).join("") : `<div class="tk-empty">${esc(emptyText)}</div>`;
    renderDetail();
    renderLevel();
  }

  function renderDetail() {
    const t = state.current;
    const empty = $("tkDetailEmpty"), body = $("tkDetailBody");
    if (!empty || !body) return;
    if (!t) {
      empty.hidden = false; body.hidden = true; body.innerHTML = "";
      return;
    }
    empty.hidden = true; body.hidden = false;
    const u = state.user;
    const mine = u && t.claimedBy === u.id;
    const canClaim = u && t.status === "open";
    const member = u && (u.isMember || u.role === "admin");
    const needFee = u && !u.isMember && u.role !== "admin";

    const rows = [];
    rows.push(`<div class="mk-d-row"><span class="mk-d-k">信源</span><span class="mk-d-v">${esc(t.sourceName || "未标注")} · ${esc(t.date || "")}</span></div>`);
    if (t.tier) rows.push(`<div class="mk-d-row"><span class="mk-d-k">档位</span><span class="mk-d-v">${esc(t.tier)} 级 · 爆款分 ${esc(t.score)}</span></div>`);
    if (t.reward) rows.push(`<div class="mk-d-row"><span class="mk-d-k">奖励</span><span class="mk-d-v">${esc(t.reward)} 积分（交付被采纳后发放）</span></div>`);
    if (t.url) rows.push(`<div class="mk-d-row"><span class="mk-d-k">原文</span><span class="mk-d-v"><a href="${esc(t.url)}" target="_blank" rel="noopener noreferrer" class="mk-link">核查一手原文 ↗</a></span></div>`);

    const angleBlock = t.angleTitle
      ? `<div class="mk-d-sec"><div class="mk-d-sec-ttl">解读角度</div>
          <div class="mk-d-angle">${esc(t.angleTitle)}</div>
          ${t.angle ? `
            ${t.angle.contrast ? `<div class="mk-d-row"><span class="mk-d-k">反差</span><span class="mk-d-v">${esc(t.angle.contrast)}</span></div>` : ""}
            ${t.angle.audience ? `<div class="mk-d-row"><span class="mk-d-k">受众</span><span class="mk-d-v">${esc(t.angle.audience)}</span></div>` : ""}
            ${t.angle.risk ? `<div class="mk-d-row"><span class="mk-d-k">合规</span><span class="mk-d-v mk-warn">${esc(t.angle.risk)}</span></div>` : ""}
          ` : `<div class="mk-d-locked">入盟后可见反差 / 受众 / 合规注意</div>`}
        </div>`
      : "";

    const summaryBlock = t.locked
      ? `<div class="mk-d-sec"><div class="mk-d-sec-ttl">爆料摘要</div><div class="mk-d-locked">入盟后可见爆料摘要（只有标题与角度钩子公开）</div></div>`
      : `<div class="mk-d-sec"><div class="mk-d-sec-ttl">爆料摘要</div><div class="mk-d-summary">${esc(t.summary || "（这条爆料没有摘要）")}</div></div>`;

    let actions = "";
    if (!u) actions = `<button type="button" class="btn btn-gold btn-sm" data-tkact="login">登录后认领</button>`;
    else if (canClaim) {
      actions = `<button type="button" class="btn btn-gold btn-sm" data-tkact="claim" data-id="${esc(t.id)}">${needFee ? `入盟并认领（扣 ${state.memberFee} 积分）` : "认领任务"}</button>`;
    } else if (mine && t.status === "claimed") {
      actions = `<button type="button" class="btn btn-gold btn-sm" data-tkact="make" data-id="${esc(t.id)}">⚡ 直接生成视频</button>
                 <button type="button" class="btn btn-sm" data-tkact="go" data-id="${esc(t.id)}">高级编辑</button>
                 <button type="button" class="btn btn-sm" data-tkact="release" data-id="${esc(t.id)}">放弃任务</button>`;
    } else if (mine) {
      actions = `<button type="button" class="btn btn-sm" data-tkact="go" data-id="${esc(t.id)}">查看工程</button>`;
    } else if (t.status === "submitted" && u.role === "admin") {
      actions = `<button type="button" class="btn btn-gold btn-sm" data-tkact="approve" data-id="${esc(t.id)}">采纳并奖励</button>
                 <button type="button" class="btn btn-sm" data-tkact="reject" data-id="${esc(t.id)}">不通过</button>`;
    } else {
      actions = `<span class="mk-d-note">${esc(t.status === "open" ? "登录后即可认领" : "这个任务已被别人认领")}</span>`;
    }

    body.innerHTML = `
      <div class="mk-d-head">
        <span class="tk-status st-${esc(t.status)}">${esc(statusLabel(t.status))}</span>
        ${mine ? '<span class="badge gold">我的任务</span>' : ""}
      </div>
      <div class="mk-d-title">${esc(t.title)}</div>
      ${(t.tags || []).length ? `<div class="mk-card-tags">${t.tags.map((x) => `<span class="mk-tag">${esc(x)}</span>`).join("")}</div>` : ""}
      <div class="mk-d-meta">${rows.join("")}</div>
      ${angleBlock}
      ${summaryBlock}
      <div class="mk-d-acts">${actions}</div>`;
  }

  /* ---------------------------------------------------------------- 数据 */
  async function loadTasks() {
    try {
      const r = await api(`/api/tasks?scope=${encodeURIComponent(state.scope)}`);
      state.tasks = r.items || [];
      state.full = Boolean(r.full);
      state.memberFee = r.memberFee || state.memberFee;
      // 选中的任务如果不在当前列表了（比如被认领后从大厅消失），清掉选中
      if (state.current && !state.tasks.some((t) => t.id === state.current.id)) state.current = null;
    } catch (e) {
      state.tasks = [];
      const msg = $("tkMsg");
      if (msg) { msg.hidden = false; msg.className = "cw-status err"; msg.textContent = e.message || "读取任务失败"; }
    }
    renderTasks();
  }

  async function refreshAll() {
    if (state.user) { try { state.access = await api("/api/video-access"); } catch (e) { state.access = null; } } else state.access = null;
    renderAccount();
    await loadTasks();
    if (window.RaibbitAuth && window.RaibbitAuth.onChange) window.RaibbitAuth.onChange(state.user);
  }

  /** 游客只看列表公开数据。登录用户另取最新状态。 */
  async function select(id) {
    const local = state.tasks.find((t) => t.id === id);
    state.current = local || null;
    document.querySelectorAll("#tkList [data-tk].is-sel").forEach(x => x.classList.remove("is-sel"));
    for (const card of $("tkList").children) {
      if (card.dataset.tk === id) { card.classList.add("is-sel"); break; }
    }
    renderDetail();
    if (!local || !state.user) return;
    try {
      const r = await api(`/api/tasks/${id}`);
      if (state.current && state.current.id === id) { state.current = r.task; renderDetail(); }
    } catch (e) { /* 列表里的那份已经够用 */ }
  }

  /* ---------------------------------------------------------------- 任务动作 */
  async function claim(id) {
    const u = state.user;
    if (!u) return openAuth("login");
    const needFee = !u.isMember && u.role !== "admin";
    if (needFee && u.credits < state.memberFee) {
      toast(`入盟需要 ${state.memberFee} 积分，你现在 ${u.credits}。找管理员发放，或先做别的。`, "err");
      return;
    }
    try {
      const r = await api(`/api/tasks/${id}/claim`, { method: "POST" });
      state.user = r.user;
      state.currentTaskId = id;
      state.current = r.task;
      state.scope = "mine";
      await refreshAll();
      toast(r.charged ? `已入盟（扣 ${r.charged} 积分）并认领任务` : "任务已认领", "ok");
      if (window.RaibbitAuth && window.RaibbitAuth.onClaimed) window.RaibbitAuth.onClaimed(r.task);
    } catch (e) {
      if (e.code === "already-claimed") toast("慢了一步，这个任务已经被别人认领了", "err");
      else toast(e.message || "认领失败", "err");
      await loadTasks();
    }
  }

  async function release(id) {
    try {
      await api(`/api/tasks/${id}/release`, { method: "POST" });
      if (state.currentTaskId === id) state.currentTaskId = "";
      state.current = null;
      toast("已放弃，任务回到大厅", "info");
      await loadTasks();
      if (window.RaibbitAuth && window.RaibbitAuth.onChange) window.RaibbitAuth.onChange(state.user);
    } catch (e) { toast(e.message || "放弃失败", "err"); }
  }

  async function review(id, approve) {
    try {
      const r = await api(`/api/tasks/${id}/review`, { method: "POST", body: JSON.stringify({ approve, note: approve ? "质量达标" : "需返工" }) });
      toast(approve ? `已采纳，奖励 ${r.task.reward || 0} 积分已发放` : "已标记不通过", approve ? "ok" : "info");
      state.current = null;
      await loadTasks();
    } catch (e) { toast(e.message || "审核失败", "err"); }
  }

  /* ---------------------------------------------------------------- 管理员发布 */
  function resetTipDraft() {
    const tip = window.RadarBridge?.getItems?.().find(x => x.id === $("tkTipPick").value);
    $("tkRadarTopic").value = tip?.topic === "bci" ? "bci" : ["aibio", "life"].includes(tip?.topic) ? "life" : "";
    $("tkAngles").value = "";
    $("tkPubMsg").textContent = "";
  }
  function fillTipPick() {
    const sel = $("tkTipPick");
    if (!sel) return;
    const items = window.RadarBridge ? window.RadarBridge.getItems() : [];
    const last = sel.value;
    const sorted = [...items].sort((a, b) => (b.aiCurated ? 1 : 0) - (a.aiCurated ? 1 : 0) || (b.score || 0) - (a.score || 0));
    sel.innerHTML = sorted.length
      ? sorted.slice(0, 60).map((it) => `<option value="${esc(it.id)}">${esc((it.titleZh || it.titleEn || "").slice(0, 60))}</option>`).join("")
      : '<option value="">雷达里还没有情报，先去「爆料雷达」抓一次</option>';
    if (last && [...sel.options].some(o => o.value === last)) sel.value = last;
    if (last !== sel.value) resetTipDraft();
  }

  async function genAngles() {
    const sel = $("tkTipPick");
    const items = window.RadarBridge ? window.RadarBridge.getItems() : [];
    const it = items.find((x) => x.id === sel.value);
    const msg = $("tkPubMsg");
    if (!it) { msg.textContent = "先在雷达里抓一次情报"; return; }
    if (!window.RadarBridge || !window.RadarBridge.hasLlm()) { msg.textContent = "还没配置大模型，先点右上角「大模型」"; return; }
    msg.textContent = "正在让 AI 想 3 个解读角度…";
    try {
      const prompt = `你是抖音「AI 生命科学 / 前沿科技」图文号主编。下面是一条待做选题，请给出 3 个差异化的解读角度。

【选题】
标题：${it.titleZh || it.titleEn}
信源：${it.sourceName}（${it.date}）
摘要：${it.summaryZh || it.summaryEn || "（无）"}

【要求】
- 每个角度要真实、可核验，不编造事实；不承诺疗效、不用绝对化用语。
- 3 个角度必须彼此不同（例如：反常识 / 数字反差 / 人物代入 / 辟谣澄清 / 产业影响）。
- 钩子必须是疑问句或强冲突句，≤20 字。

只输出一个合法 JSON 对象，不要任何解释：
{"angles":[{"title":"问句钩子","contrast":"一句话极致反差","audience":"目标受众","risk":"合规注意一句话"}]}`;
      const res = await window.RadarBridge.streamChat(
        [{ role: "system", content: "你是极其挑剔的中文科技内容主编，只输出合法 JSON。" }, { role: "user", content: prompt }],
        { maxTokens: 2048, temperature: 0.6, timeoutMs: 90000 }
      );
      const raw = String(res.content || "").replace(/```json\s*/gi, "").replace(/```\s*/g, "");
      const a = raw.indexOf("{"), b = raw.lastIndexOf("}");
      const obj = JSON.parse(raw.slice(a, b + 1));
      const list = (obj.angles || []).slice(0, 4);
      if (!list.length) throw new Error("模型没给出角度");
      if (sel.value !== it.id) return;
      $("tkAngles").value = list.map((x) => [x.title, x.contrast, x.audience, x.risk].map((v) => String(v || "").replace(/[｜|]/g, "/")).join("｜")).join("\n");
      msg.textContent = `已生成 ${list.length} 个角度，可改完再发布。`;
    } catch (e) {
      msg.textContent = "生成角度失败：" + (e.message || e);
    }
  }

  async function pubFromTip() {
    const sel = $("tkTipPick");
    const items = window.RadarBridge ? window.RadarBridge.getItems() : [];
    const it = items.find((x) => x.id === sel.value);
    const msg = $("tkPubMsg");
    if (!it) { msg.textContent = "先选一条爆料"; return; }
    const topic = $("tkRadarTopic").value;
    if (!["bci","life"].includes(topic)) { msg.textContent = "请先核对这条爆料的赛道"; return; }
    const angles = $("tkAngles").value.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
      const [title, contrast, audience, risk] = l.split(/[｜|]/).map((x) => x.trim());
      return { title, contrast, audience, risk };
    }).filter((x) => x.title);
    if (!angles.length) { msg.textContent = "至少写一个角度（每行一个，格式：钩子｜反差｜受众｜风险）"; return; }
    try {
      const r = await api("/api/tasks/from-tip", {
        method: "POST",
        body: JSON.stringify({
          tip: {
            topic, id: it.id, title: it.titleZh || it.titleEn, summary: it.summaryZh || it.summaryEn,
            sourceName: it.sourceName, date: it.date, url: it.url, tier: it.aiTier || "", score: it.score,
            contrastLine: it.contrastLine, memeHook: it.memeHook, aiReason: it.aiReason,
            tags: (it.tags || []).map((t) => t.label || t)
          },
          angles, reward: Number($("tkTipReward").value) || 0
        })
      });
      if (r.created.length) {
        msg.textContent = `已发布 ${r.created.length} 个任务。`;
        $("tkAngles").value = "";
        toast(`已发布 ${r.created.length} 个任务`, "ok");
      } else {
        msg.textContent = "这条爆料已经发布过了，没有重复创建。";
      }
      state.scope = "market";
      await loadTasks();
    } catch (e) { msg.textContent = e.message || "发布失败"; }
  }

  async function createManual() {
    const title = $("tkNewTitle").value.trim();
    if (!title) return toast("先填标题", "err");
    try {
      await api("/api/tasks", {
        method: "POST",
        body: JSON.stringify({
          title, summary: $("tkNewSummary").value, sourceName: $("tkNewSource").value,
          date: $("tkNewDate").value, url: $("tkNewUrl").value, reward: Number($("tkNewReward").value) || 0
        })
      });
      ["tkNewTitle", "tkNewSummary", "tkNewSource", "tkNewDate", "tkNewUrl", "tkNewReward"].forEach((id) => { $(id).value = ""; });
      toast("任务已发布", "ok");
      state.scope = "market";
      await loadTasks();
    } catch (e) { toast(e.message || "发布失败", "err"); }
  }

  /* ---------------------------------------------------------------- 账号弹窗 */
  const REASON_LABEL = {
    signup: "注册赠送", "alliance-fee": "入盟费", "task-reward": "任务奖励",
    "admin-grant": "管理员发放", topup: "充值（内测免费）"
  };

  function renderAcctInfo() {
    const u = state.user;
    if (!u) return;
    $("acctInfo").innerHTML = `${esc(u.username)}（${u.role === "admin" ? "管理员" : "成员"}）· 余额 <b>${u.credits}</b> 积分 · ${u.isMember ? `联盟成员（${esc(String(u.memberSince).slice(0, 10))} 入盟）` : "未入盟"}`;
  }

  async function loadTopup() {
    const box = $("acctTopupBox");
    if (!box) return;
    const msg = $("acctTopupMsg");
    try {
      const r = await api("/api/credits/topup");
      if (!r.enabled) { box.hidden = true; return; }
      box.hidden = false;
      $("acctTopupOptions").innerHTML = (r.options || []).map((n) =>
        `<button type="button" class="btn btn-gold btn-xs" data-topup="${n}">+${n} 积分</button>`).join("");
      const left = Math.max(0, (r.dailyCap || 0) - (r.today || 0));
      msg.textContent = `今天已充 ${r.today || 0} 积分，单日上限 ${r.dailyCap}（还可充 ${left}）`;
      msg.className = "as-note";
    } catch (e) {
      box.hidden = true;
    }
  }

  async function doTopup(amount) {
    const msg = $("acctTopupMsg");
    msg.className = "as-note";
    msg.textContent = "充值中…";
    try {
      const r = await api("/api/credits/topup", { method: "POST", body: JSON.stringify({ amount }) });
      state.user = r.user;
      renderAccount();
      renderAcctInfo();
      await loadTopup();
      await loadLedger();
      toast(`已到账 ${r.charged} 积分（内测免费）`, "ok");
    } catch (e) {
      msg.className = "as-note mk-warn";
      msg.textContent = e.message || "充值失败";
    }
  }

  async function loadLedger() {
    const u = state.user;
    if (!u) return;
    $("acctLedger").innerHTML = '<div class="tk-empty">读取中…</div>';
    try {
      const r = await api(`/api/users/${u.id}/ledger`);
      const rows = r.entries || [];
      $("acctLedger").innerHTML = rows.length
        ? rows.slice().reverse().map((e) => `<div class="tk-led"><span class="${e.delta > 0 ? "pos" : "neg"}">${e.delta > 0 ? "+" : ""}${e.delta}</span><span>${esc(REASON_LABEL[e.reason] || e.reason)}</span><span class="tk-led-at">${esc(String(e.at).slice(5, 16).replace("T", " "))}</span></div>`).join("")
        : '<div class="tk-empty">还没有积分记录。</div>';
    } catch (e) {
      $("acctLedger").innerHTML = '<div class="tk-empty">读取失败。</div>';
    }
  }

  /* ---------------------------------------------------------------- 视频核款后台（管理员） */
  const VA_STATE_LABEL = { open: "待支付", review: "待核款", more_info: "待补资料", paid: "已开通" };
  async function loadVaOrders() {
    const box = $("acctVaBox"), list = $("vaOrderList"), msg = $("vaMsg");
    if (!box || !list) return;
    box.hidden = false;
    list.innerHTML = '<div class="tk-empty">读取中…</div>';
    if (msg) { msg.className = "as-note"; msg.textContent = ""; }
    try {
      const r = await api("/api/admin/video-access/orders");
      const rows = r.items || [];
      list.innerHTML = rows.length ? rows.map((o) => {
        const state = esc(VA_STATE_LABEL[o.state] || o.state);
        const pending = o.state === "review" || o.state === "more_info";
        return `<div class="tk-led" data-vacode="${esc(o.code)}" style="flex-wrap:wrap;gap:6px;">
          <span>${esc(o.code)}</span><span>${esc(o.uid)}</span><span>${state}</span>
          <span>${(Number(o.amountFen || 0) / 100).toFixed(2)} 元</span>
          ${pending
            ? `<input class="inp" data-vareceipt placeholder="微信交易单号/凭据" style="width:150px;" /><button type="button" class="btn btn-gold btn-xs" data-vaact="approve">确认到账</button><button type="button" class="btn btn-xs" data-vaact="more_info">要补资料</button>`
            : `<span class="as-note" style="margin:0;">凭据：${esc(o.receipt || "—")}</span>`}
        </div>`;
      }).join("") : '<div class="tk-empty">暂无视频订单。</div>';
    } catch (e) {
      list.innerHTML = "";
      if (msg) {
        msg.className = "as-note mk-warn";
        msg.textContent = e.status === 403
          ? "当前账号没有核款权限（服务器需开启 RAIBBIT_CAN_RECONCILE=1，且不能审批自己的购买）"
          : (e.message || "读取订单失败");
      }
    }
  }

  function openAcct() {
    const u = state.user;
    if (!u) return openAuth("login");
    renderAcctInfo();
    $("acctAdminBox").hidden = u.role !== "admin";
    const vaBox = $("acctVaBox"); if (vaBox) vaBox.hidden = u.role !== "admin";
    $("acctTopupMsg").textContent = "";
    const m = $("modalAcct");
    m.classList.remove("hidden"); m.classList.add("flex");
    loadTopup();
    loadLedger();
    if (u.role === "admin") {
      loadVaOrders();
      api("/api/users").then((r) => {
        $("grantUser").innerHTML = (r.items || []).map((x) => `<option value="${esc(x.id)}">${esc(x.username)}（${x.credits} 积分${x.isMember ? " · 成员" : ""}）</option>`).join("");
      }).catch(() => {});
    }
  }
  function closeAcct() {
    const m = $("modalAcct");
    m.classList.add("hidden"); m.classList.remove("flex");
  }

  /* ---------------------------------------------------------------- 绑定 */
  function bind() {
    const on = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };
    on("acctLogin", "click", () => openAuth("login"));
    on("acctBtn", "click", openAcct);
    on("authClose", "click", closeAuth);
    on("acctClose", "click", closeAcct);
    on("authSubmit", "click", submitAuth);
    on("acctLogout", "click", logout);
    for (const id of ["authUser", "authPass"]) on(id, "keydown", (e) => { if (e.key === "Enter") submitAuth(); });
    const tabs = $("authTabs");
    if (tabs) tabs.addEventListener("click", (e) => {
      const b = e.target.closest("[data-authmode]");
      if (b) openAuth(b.dataset.authmode);
    });
    for (const id of ["modalAuth", "modalAcct"]) on(id, "click", (e) => { if (e.target.id === id) (id === "modalAuth" ? closeAuth : closeAcct)(); });

    // 视频核款后台：管理员在账号弹窗里确认到账 / 标记补资料
    const vaList = $("vaOrderList");
    if (vaList) vaList.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-vaact]");
      const row = b && b.closest("[data-vacode]");
      if (!b || !row) return;
      const code = row.dataset.vacode, decision = b.dataset.vaact, msg = $("vaMsg");
      const body = { decision };
      if (decision === "approve") {
        const receipt = (row.querySelector("[data-vareceipt]")?.value || "").trim();
        if (!receipt) { if (msg) { msg.className = "as-note mk-warn"; msg.textContent = "请先填入微信收款流水凭据（交易单号或必要部分）"; } return; }
        Object.assign(body, { amountFen: 990, matchedCode: code, receipt });
      }
      b.disabled = true;
      try {
        await api(`/api/admin/video-access/${encodeURIComponent(code)}/review`, { method: "POST", body: JSON.stringify(body) });
        toast(decision === "approve" ? "已确认到账，该账号一个月内不限条数生成" : "已标记为需要补充资料", "ok");
        await loadVaOrders();
      } catch (err) {
        if (msg) { msg.className = "as-note mk-warn"; msg.textContent = err.message || "操作失败"; }
        b.disabled = false;
      }
    });

    // 标签页
    const tkTabs = $("tkTabs");
    if (tkTabs) tkTabs.addEventListener("click", (e) => {
      const b = e.target.closest("[data-tkscope]");
      if (!b) return;
      state.scope = b.dataset.tkscope;
      state.current = null;
      loadTasks();
    });

    // 筛选
    on("tkSearch", "input", (e) => { state.filters.q = e.target.value; renderTasks(); });
    on("tkSort", "change", (e) => { state.filters.sort = e.target.value; renderTasks(); });
    const tier = $("tkFltTier");
    if (tier) tier.addEventListener("click", (e) => {
      const b = e.target.closest("[data-tier]");
      if (!b) return;
      state.filters.tier = b.dataset.tier;
      document.querySelectorAll("#tkFltTier [data-tier]").forEach((x) => x.classList.toggle("is-on", x === b));
      renderTasks();
    });
    const topicBox = $("tkFltTopic");
    if (topicBox) topicBox.addEventListener("click", (e) => {
      const b = e.target.closest("[data-topic]");
      if (!b) return;
      state.filters.topic = b.dataset.topic;
      renderTasks();
    });
    const when = $("tkFltWhen");
    if (when) when.addEventListener("click", (e) => {
      const b = e.target.closest("[data-when]");
      if (!b) return;
      state.filters.when = b.dataset.when;
      renderTasks();
    });
    const tags = $("tkFltTags");
    if (tags) tags.addEventListener("click", (e) => {
      const b = e.target.closest("[data-tag]");
      if (!b) return;
      const v = b.dataset.tag;
      const i = state.filters.tags.indexOf(v);
      if (i >= 0) state.filters.tags.splice(i, 1); else state.filters.tags.push(v);
      renderTasks();
    });
    const srcs = $("tkFltSources");
    if (srcs) srcs.addEventListener("click", (e) => {
      const b = e.target.closest("[data-source]");
      if (!b) return;
      state.filters.source = b.dataset.source;
      renderTasks();
    });
    on("tkFltReset", "click", () => {
      state.filters = { q: "", tier: "", topic: "", tags: [], source: "", sort: "new", when: "" };
      const s = $("tkSearch"); if (s) s.value = "";
      const so = $("tkSort"); if (so) so.value = "new";
      document.querySelectorAll("#tkFltTier [data-tier]").forEach((x) => x.classList.toggle("is-on", x.dataset.tier === ""));
      renderTasks();
    });

    // 列表：点卡片选中；详情面板里点按钮执行动作
    const list = $("tkList");
    if (list) list.addEventListener("click", (e) => {
      const card = e.target.closest("[data-tk]");
      if (card) select(card.dataset.tk);
    });
    const detail = $("tkDetailBody");
    if (detail) detail.addEventListener("click", onAction);
    on("tkRefresh", "click", loadTasks);
    on("tkBtnJoin", "click", () => {
      const first = state.tasks.find((t) => t.status === "open");
      if (first) return select(first.id);
      $("tkJoinMsg").textContent = "现在没有可认领的任务；入盟会在你认领第一条任务时自动完成。";
    });

    // 管理员发布
    const pubMode = document.querySelector(".mk-pub-mode");
    if (pubMode) pubMode.addEventListener("click", (e) => {
      const b = e.target.closest("[data-pubmode]");
      if (!b) return;
      document.querySelectorAll("[data-pubmode]").forEach((x) => x.classList.toggle("is-on", x === b));
      $("tkPubTip").hidden = b.dataset.pubmode !== "tip";
      $("tkPubManual").hidden = b.dataset.pubmode !== "manual";
      if (b.dataset.pubmode === "tip") fillTipPick();
    });
    const adm = $("tkAdminCard");
    if (adm) adm.addEventListener("toggle", () => { if (adm.open) fillTipPick(); });
    on("tkTipPick", "change", resetTipDraft);
    on("tkBtnGenAngles", "click", genAngles);
    on("tkBtnPubTip", "click", pubFromTip);
    on("tkBtnCreate", "click", createManual);

    // 内测期免费充值
    const topupBox = $("acctTopupOptions");
    if (topupBox) topupBox.addEventListener("click", (e) => {
      const b = e.target.closest("[data-topup]");
      if (b) doTopup(Number(b.dataset.topup));
    });

    // 管理员发积分
    on("grantBtn", "click", async () => {
      const userId = $("grantUser").value;
      const amount = Number($("grantAmount").value);
      if (!userId || !amount) { $("grantMsg").textContent = "选一个用户，填一个整数金额"; return; }
      try {
        const r = await api("/api/credits/grant", { method: "POST", body: JSON.stringify({ userId, amount, reason: "admin-grant" }) });
        $("grantMsg").textContent = `已发放，${r.user.username} 现在 ${r.user.credits} 积分`;
        $("grantAmount").value = "";
        await refreshAll();
      } catch (e) { $("grantMsg").textContent = e.message || "发放失败"; }
    });

    // 二级工作区：面包屑返回大厅
    on("wkBack", "click", () => {
      if (window.RaibbitAuth && window.RaibbitAuth.onBack) window.RaibbitAuth.onBack();
    });
  }

  function onAction(e) {
    const b = e.target.closest("[data-tkact]");
    if (!b) return;
    const act = b.dataset.tkact, id = b.dataset.id;
    if (act === "login") openAuth("login");
    else if (act === "claim") claim(id);
    else if (act === "release") release(id);
    else if (act === "approve") review(id, true);
    else if (act === "reject") review(id, false);
    else if (act === "go") {
      const t = state.current && state.current.id === id ? state.current : state.tasks.find((x) => x.id === id);
      state.currentTaskId = id;
      if (t && window.RaibbitAuth && window.RaibbitAuth.onClaimed) window.RaibbitAuth.onClaimed(t, { reopen: true });
    }
    else if (act === "make") {
      // 任务直连极简流水线：带入任务内容并立即开跑
      const t = state.current && state.current.id === id ? state.current : state.tasks.find((x) => x.id === id);
      state.currentTaskId = id;
      if (t && window.RaibbitAuth && window.RaibbitAuth.onClaimed) window.RaibbitAuth.onClaimed(t, { pipeline: true });
    }
  }

  /* ---------------------------------------------------------------- 视频权益 / 扫码核款 */
  let payResolve = null;
  function openPay(code, onDone) {
    const m = $("modalPay");
    if (!m) { if (onDone) onDone(false); return; }
    payResolve = onDone || null;
    $("payOrderCode").textContent = code || "—";
    const remark = $("payRemark");
    if (remark) remark.textContent = state.user ? "付款时请在备注中填写你的账号名：" + state.user.username + "，付款后点下方按钮提交核款申请" : "付款时请在备注中填写你的账号名，付款后点下方按钮提交核款申请";
    const msg = $("payMsg"); if (msg) msg.hidden = true;
    m.classList.remove("hidden"); m.classList.add("flex");
  }
  function closePay(ok) {
    const m = $("modalPay");
    if (m) { m.classList.add("hidden"); m.classList.remove("flex"); }
    const cb = payResolve; payResolve = null;
    if (cb) cb(Boolean(ok));
  }
  function bindPay() {
    const m = $("modalPay"), close = $("payClose"), report = $("payReport"), dl = $("payDownload");
    if (close) close.addEventListener("click", () => closePay(false));
    if (m) m.addEventListener("click", (e) => { if (e.target === m) closePay(false); });
    if (dl) dl.addEventListener("click", () => {
      const a = document.createElement("a");
      a.href = $("payQrImg").src; a.download = "孢子AI-wechat-pay.png"; a.click();
    });
    if (report) report.addEventListener("click", async () => {
      const code = $("payOrderCode").textContent.trim();
      const msg = $("payMsg");
      if (!code || code === "—") return;
      report.disabled = true;
      try {
        const r = await api(`/api/video-access/orders/${encodeURIComponent(code)}/reported`, { method: "POST", body: "{}" });
        if (msg) {
          msg.hidden = false; msg.className = "cw-status ok";
          msg.textContent = "已提交核款申请，等待核款，请勿重复支付。核款通过后一个月内不限条数制作。";
        }
        report.textContent = "已提交，等待核款";
        if (window.RaibbitAuth && window.RaibbitAuth.onChange) window.RaibbitAuth.onChange(state.user);
      } catch (e) {
        if (msg) { msg.hidden = false; msg.className = "cw-status err"; msg.textContent = e.message || "提交失败"; }
      } finally { report.disabled = false; }
    });
  }

  /* ---------------------------------------------------------------- 视频权益：预留 / 确认 / 导出闸 */
  let exportAccess = null;
  function reserveVideoAccess(body) {
    return api("/api/video-access/reserve", { method: "POST", body: JSON.stringify(body || {}) });
  }
  function concludeVideoAccess(body) {
    return api("/api/video-access/conclude", { method: "POST", body: JSON.stringify(body || {}) });
  }
  /** 制作/导出前向服务端预留：trial（首条）/ revision（同作品返修）/ unlimited（已开通）/ payment_required */
  async function checkVideoAccess(body) {
    let r;
    try { r = await reserveVideoAccess(body || {}); }
    catch (e) { toast(e.message || "视频权益校验失败", "err"); return { ok: false, error: e }; }
    if (r.kind === "payment_required") {
      await window.RaibbitAuth.requireVideoPayment();
      toast("需微信支付 ¥9.90 开通一个月，核款通过后刷新页面再制作", "info");
      return { ok: false, payment_required: true, rootId: r.rootId };
    }
    if (r.kind === "trial") exportAccess = { rootId: r.rootId, ticket: r.ticket };
    return { ok: true, kind: r.kind, rootId: r.rootId, ticket: r.ticket || "" };
  }
  /** 工坊四个导出入口统一走这里：未开通/首条已用完时先拦下 */
  async function guardVideoAccess() {
    let pid = "", rootId = "";
    try { pid = window.RaibbitAssets?.currentProjectId?.() || ""; } catch (e) { /* 未就绪 */ }
    try { rootId = window.RaibbitAssets?.getRootId?.() || ""; } catch (e) { /* 未就绪 */ }
    return checkVideoAccess(pid ? { projectId: pid } : (rootId ? { rootId } : {}));
  }
  /** 导出成功回调：把首条试用记为已使用（幂等） */
  async function onVideoExported() {
    const a = exportAccess; exportAccess = null;
    if (!a) return;
    try {
      await concludeVideoAccess({ rootId: a.rootId, ticket: a.ticket, outcome: "validated_video", terminal: true, activeJobs: 0, hasDeliverable: true });
    } catch (e) { /* 下次保存工程/导出会重试 */ }
  }
  window.__raibbitGuardExport = (run) => {
    guardVideoAccess().then((r) => { if (r && r.ok) run(); });
  };

  /* ---------------------------------------------------------------- 新手引导 */
  const LS_GUIDE = "raibbit_guide_dismissed";
  function openGuide() {
    const m = $("modalGuide");
    if (!m) return;
    m.classList.remove("hidden"); m.classList.add("flex");
  }
  function closeGuide() {
    const m = $("modalGuide");
    if (!m) return;
    m.classList.add("hidden"); m.classList.remove("flex");
  }
  function bindGuide() {
    bindPay();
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

  async function boot() {
    try { state.token = localStorage.getItem(LS_TOKEN) || ""; } catch (e) { state.token = ""; }
    bind();
    bindGuide();
    if (state.token) {
      try { const r = await api("/api/auth/me"); state.user = r.user; }
      catch (e) { state.token = ""; state.user = null; try { localStorage.removeItem(LS_TOKEN); } catch (e2) { /* 忽略 */ } }
    }
    // 新用户首条免费，¥9.90 开通一个月内不限条数；旧按次入场费已取消
    document.querySelectorAll('[data-view="video"]').forEach((b) => {
      b.title = "新用户免费制作 1 条视频（含返修），¥9.90 开通一个月内不限条数";
    });
    const gs = $("tkGoStudio");
    if (gs) {
      gs.textContent = "🎬 直接做视频";
      gs.title = "新用户免费制作 1 条视频（含返修），¥9.90 开通一个月内不限条数";
    }
    await refreshAll();
    // 首次进入自动展示引导；已「不再提示」则不展示，但右侧常驻入口一直在
    let guideDismissed = false;
    try { guideDismissed = localStorage.getItem(LS_GUIDE) === "1"; } catch (e) { /* 隐私模式 */ }
    if (!guideDismissed) openGuide();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  /** 给外壳（shell.js / shell-assets.js）用 */
  window.RaibbitAuth = {
    state,
    api,
    refresh: refreshAll,
    openAuth,
    openAcct,
    toast,
    user: () => state.user,
    isAdmin: () => Boolean(state.user && state.user.role === "admin"),
    canRadar: () => RADAR_ENABLED && Boolean(state.user && (state.user.role === "admin" || state.access?.plan === "unlimited")),
    renderLevel,
    /** 当前任务：优先用详情面板里那份完整的，否则回列表里找 */
    currentTask: () => (state.current && state.current.id === state.currentTaskId ? state.current : null)
      || state.tasks.find((t) => t.id === state.currentTaskId) || null,
    /** 免认领进视频工坊：服务端按次扣入场费（有认领中的任务 / 管理员免费）。余额不足抛 402。 */
    /** 视频权益查询：首条免费 / 返修 / 已开通放行；待付款返回 payment_required */
    async enterStudio() {
      await api("/api/studio/enter", { method: "POST", body: "{}" });
      const access = await api("/api/video-access");
      return { charged: 0, reason: access.plan === "unlimited" ? "unlimited" : "starter", access };
    },
    reserveVideoAccess,
    concludeVideoAccess,
    checkVideoAccess,
    guardVideoAccess,
    onVideoExported,
    /** 需要付款时：创建幂等订单并弹出真实收款码，用户自报只改状态为 review */
    async requireVideoPayment() {
      const acc = await api("/api/video-access/orders", { method: "POST", body: "{}" });
      if (acc.order && acc.order.state === "paid") return true;
      return new Promise((resolve) => {
        openPay(acc.order ? acc.order.code : "", (ok) => resolve(Boolean(ok)));
      });
    },
    openPayDialog: (code, done) => openPay(code, done),
    submitCurrent(projectId) {
      if (!state.currentTaskId) return Promise.resolve(null);
      return api(`/api/tasks/${state.currentTaskId}/submit`, { method: "POST", body: JSON.stringify({ projectId }) });
    },
    clearCurrent() { state.currentTaskId = ""; renderLevel(); }
  };
})();
