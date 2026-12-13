/* 账号 · 积分 · 联盟勋章 · 任务大厅。
   门禁的真相在服务端：/api/tasks 对未入盟的会话根本不下发 summary 字段，
   这里只负责把服务端给的按状态渲染，并处理登录 / 认领 / 提交 / 审核。 */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const LS_TOKEN = "raibbit_auth_token";

  const state = { token: "", user: null, tasks: [], full: false, memberFee: 100, mode: "login", currentTaskId: "" };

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
      throw e;
    }
    return j;
  }

  function toast(msg, type) {
    if (window.RaibbitAuth && window.RaibbitAuth.toast) return window.RaibbitAuth.toast(msg, type);
    if (window.StudioBridge && window.StudioBridge.toast) return window.StudioBridge.toast(msg, type);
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
    state.token = ""; state.user = null;
    try { localStorage.removeItem(LS_TOKEN); } catch (e) { /* 忽略 */ }
    api("/api/auth/logout", { method: "POST" }).catch(() => {});
    closeAcct();
    refreshAll();
    toast("已退出登录", "info");
  }

  /* ---------------------------------------------------------------- 顶栏：积分 + 勋章 */
  function renderAccount() {
    const u = state.user;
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
    // 爆料雷达只有管理员能看到：非管理员浏览器里压根不会跑抓取，拿不到摘要
    $("appStepRadar").hidden = u.role !== "admin";
  }

  /* ---------------------------------------------------------------- 任务大厅 */
  function statusLabel(s) {
    return { open: "待认领", claimed: "制作中", submitted: "待审核", approved: "已采纳", rejected: "未通过" }[s] || s;
  }

  function renderTasks() {
    const list = $("tkList");
    if (!list) return;
    const u = state.user;
    $("tkCount").textContent = `${state.tasks.length} 个任务`;
    $("tkJoinCard").hidden = !u || u.isMember || u.role === "admin";
    $("tkFeeBadge").textContent = `${state.memberFee} 积分`;
    $("tkFeeText").textContent = String(state.memberFee);
    $("tkAdminCard").hidden = !(u && u.role === "admin");
    $("tkReviewCard").hidden = !(u && u.role === "admin");

    if (!state.tasks.length) {
      list.innerHTML = '<div class="tk-empty">还没有任务。管理员发布后就会出现在这里。</div>';
    } else {
      list.innerHTML = state.tasks.map((t) => {
        const mine = u && t.claimedBy === u.id;
        const canClaim = u && t.status === "open";
        const locked = t.locked;
        return `<div class="tk-row ${mine ? "is-mine" : ""}" data-tk="${esc(t.id)}">
          <div class="tk-main">
            <div class="tk-top">
              <span class="tk-status st-${esc(t.status)}">${esc(statusLabel(t.status))}</span>
              ${t.tier ? `<span class="badge pine">${esc(t.tier)} 级 · ${esc(t.score)}</span>` : ""}
              <span class="tk-meta">${esc(t.sourceName || "未标注信源")} · ${esc(t.date || "")}</span>
              ${t.reward ? `<span class="tk-reward">奖励 ${esc(t.reward)} 积分</span>` : ""}
              ${mine ? '<span class="badge gold">我的任务</span>' : ""}
            </div>
            <div class="tk-title">${esc(t.title)}</div>
            ${locked
              ? `<div class="tk-locked">入盟后可见爆料摘要（只有标题公开）</div>`
              : `<div class="tk-summary">${esc(t.summary || "（这条爆料没有摘要）")}</div>`}
          </div>
          <div class="tk-acts">
            ${canClaim ? `<button type="button" class="btn btn-gold btn-xs" data-tkact="claim" data-id="${esc(t.id)}">认领任务</button>` : ""}
            ${!u ? `<button type="button" class="btn btn-xs" data-tkact="login">登录后认领</button>` : ""}
            ${mine && t.status === "claimed" ? `<button type="button" class="btn btn-gold btn-xs" data-tkact="go" data-id="${esc(t.id)}">去做视频</button>` : ""}
            ${mine && t.status === "claimed" ? `<button type="button" class="btn btn-xs" data-tkact="release" data-id="${esc(t.id)}">放弃</button>` : ""}
            ${mine && t.status !== "claimed" ? `<button type="button" class="btn btn-xs" data-tkact="go" data-id="${esc(t.id)}">查看工程</button>` : ""}
          </div>
        </div>`;
      }).join("");
    }

    if (u && u.role === "admin") {
      const pending = state.tasks.filter((t) => t.status === "submitted");
      $("tkReviewList").innerHTML = pending.length
        ? pending.map((t) => `<div class="tk-row" data-tk="${esc(t.id)}">
            <div class="tk-main">
              <div class="tk-top"><span class="tk-status st-submitted">待审核</span><span class="tk-meta">${esc(t.sourceName)} · ${esc(t.date)}</span></div>
              <div class="tk-title">${esc(t.title)}</div>
              ${t.projectId ? `<div class="tk-summary">工程：${esc(t.projectId)}</div>` : ""}
            </div>
            <div class="tk-acts">
              <button type="button" class="btn btn-gold btn-xs" data-tkact="approve" data-id="${esc(t.id)}">采纳并奖励</button>
              <button type="button" class="btn btn-xs" data-tkact="reject" data-id="${esc(t.id)}">不通过</button>
            </div>
          </div>`).join("")
        : '<div class="tk-empty">没有待审核的交付。</div>';
    }
  }

  async function loadTasks() {
    try {
      const r = await api("/api/tasks");
      state.tasks = r.items || [];
      state.full = Boolean(r.full);
      state.memberFee = r.memberFee || state.memberFee;
    } catch (e) {
      state.tasks = [];
    }
    renderTasks();
  }

  async function refreshAll() {
    renderAccount();
    await loadTasks();
    if (window.RaibbitAuth && window.RaibbitAuth.onChange) window.RaibbitAuth.onChange(state.user);
  }

  /* ---------------------------------------------------------------- 任务动作 */
  async function claim(id) {
    const u = state.user;
    if (!u) return openAuth("login");
    const t = state.tasks.find((x) => x.id === id);
    if (!t) return;
    const needFee = !u.isMember && u.role !== "admin";
    if (needFee && u.credits < state.memberFee) {
      toast(`入盟需要 ${state.memberFee} 积分，你现在 ${u.credits}。找管理员发放，或先做别的。`, "err");
      return;
    }
    try {
      const r = await api(`/api/tasks/${id}/claim`, { method: "POST" });
      state.user = r.user;
      state.currentTaskId = id;
      await refreshAll();
      toast(r.charged ? `已入盟（扣 ${r.charged} 积分）并认领任务` : "任务已认领", "ok");
      // 认领完直接把摘要灌进文案工坊，省得用户再回来找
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
      toast("已放弃，任务回到待认领", "info");
      await loadTasks();
    } catch (e) { toast(e.message || "放弃失败", "err"); }
  }

  async function review(id, approve) {
    try {
      const r = await api(`/api/tasks/${id}/review`, { method: "POST", body: JSON.stringify({ approve, note: approve ? "质量达标" : "需返工" }) });
      toast(approve ? `已采纳，奖励 ${r.task.reward || 0} 积分已发放` : "已标记不通过", approve ? "ok" : "info");
      await loadTasks();
    } catch (e) { toast(e.message || "审核失败", "err"); }
  }

  async function joinAlliance() {
    const u = state.user;
    if (!u) return openAuth("login");
    if (u.credits < state.memberFee) {
      $("tkJoinMsg").textContent = `积分不够：需要 ${state.memberFee}，现有 ${u.credits}`;
      $("tkJoinMsg").className = "cw-count bad";
      return;
    }
    // 入盟本身不需要任务：随便认领一条会自动入盟，这里给没有想好做哪条的人一个入口
    const firstOpen = state.tasks.find((t) => t.status === "open");
    if (firstOpen) return claim(firstOpen.id);
    $("tkJoinMsg").textContent = "现在没有可认领的任务；入盟会在你认领第一条任务时自动完成。";
    $("tkJoinMsg").className = "cw-count";
  }

  /* ---------------------------------------------------------------- 账号弹窗 */
  function openAcct() {
    const u = state.user;
    if (!u) return openAuth("login");
    $("acctInfo").innerHTML = `${esc(u.username)}（${u.role === "admin" ? "管理员" : "成员"}）· 余额 <b>${u.credits}</b> 积分 · ${u.isMember ? `联盟成员（${esc(String(u.memberSince).slice(0, 10))} 入盟）` : "未入盟"}`;
    $("acctAdminBox").hidden = u.role !== "admin";
    $("acctLedger").innerHTML = '<div class="tk-empty">读取中…</div>';
    const m = $("modalAcct");
    m.classList.remove("hidden"); m.classList.add("flex");
    api(`/api/users/${u.id}/ledger`).then((r) => {
      const rows = r.entries || [];
      $("acctLedger").innerHTML = rows.length
        ? rows.slice().reverse().map((e) => `<div class="tk-led"><span class="${e.delta > 0 ? "pos" : "neg"}">${e.delta > 0 ? "+" : ""}${e.delta}</span><span>${esc(e.reason)}</span><span class="tk-led-at">${esc(String(e.at).slice(5, 16).replace("T", " "))}</span></div>`).join("")
        : '<div class="tk-empty">还没有积分记录。</div>';
    }).catch(() => { $("acctLedger").innerHTML = '<div class="tk-empty">读取失败。</div>'; });
    if (u.role === "admin") {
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
    const login = $("acctLogin");
    if (login) login.addEventListener("click", () => openAuth("login"));
    const acctBtn = $("acctBtn");
    if (acctBtn) acctBtn.addEventListener("click", openAcct);
    const close = $("authClose");
    if (close) close.addEventListener("click", closeAuth);
    const close2 = $("acctClose");
    if (close2) close2.addEventListener("click", closeAcct);
    const submit = $("authSubmit");
    if (submit) submit.addEventListener("click", submitAuth);
    const tabs = $("authTabs");
    if (tabs) tabs.addEventListener("click", (e) => {
      const b = e.target.closest("[data-authmode]");
      if (b) openAuth(b.dataset.authmode);
    });
    for (const id of ["authUser", "authPass"]) {
      const el = $(id);
      if (el) el.addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });
    }
    const modal = $("modalAuth");
    if (modal) modal.addEventListener("click", (e) => { if (e.target.id === "modalAuth") closeAuth(); });
    const modal2 = $("modalAcct");
    if (modal2) modal2.addEventListener("click", (e) => { if (e.target.id === "modalAcct") closeAcct(); });
    const out = $("acctLogout");
    if (out) out.addEventListener("click", logout);
    const grant = $("grantBtn");
    if (grant) grant.addEventListener("click", async () => {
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

    const refresh = $("tkRefresh");
    if (refresh) refresh.addEventListener("click", loadTasks);
    const join = $("tkBtnJoin");
    if (join) join.addEventListener("click", joinAlliance);
    const create = $("tkBtnCreate");
    if (create) create.addEventListener("click", async () => {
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
        await loadTasks();
      } catch (e) { toast(e.message || "发布失败", "err"); }
    });

    const list = $("tkList");
    if (list) list.addEventListener("click", onTaskClick);
    const rev = $("tkReviewList");
    if (rev) rev.addEventListener("click", onTaskClick);
  }

  function onTaskClick(e) {
    const b = e.target.closest("[data-tkact]");
    if (!b) return;
    const act = b.dataset.tkact, id = b.dataset.id;
    if (act === "login") openAuth("login");
    else if (act === "claim") claim(id);
    else if (act === "release") release(id);
    else if (act === "approve") review(id, true);
    else if (act === "reject") review(id, false);
    else if (act === "go") {
      const t = state.tasks.find((x) => x.id === id);
      state.currentTaskId = id;
      if (t && window.RaibbitAuth && window.RaibbitAuth.onClaimed) window.RaibbitAuth.onClaimed(t, { reopen: true });
    }
  }

  async function boot() {
    try { state.token = localStorage.getItem(LS_TOKEN) || ""; } catch (e) { state.token = ""; }
    bind();
    if (state.token) {
      try { const r = await api("/api/auth/me"); state.user = r.user; }
      catch (e) { state.token = ""; state.user = null; try { localStorage.removeItem(LS_TOKEN); } catch (e2) { /* 忽略 */ } }
    }
    await refreshAll();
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
    toast: (m, t) => { if (window.StudioBridge && window.StudioBridge.toast) window.StudioBridge.toast(m, t); },
    user: () => state.user,
    isAdmin: () => Boolean(state.user && state.user.role === "admin"),
    currentTask: () => state.tasks.find((t) => t.id === state.currentTaskId) || null,
    submitCurrent(projectId) {
      if (!state.currentTaskId) return Promise.resolve(null);
      return api(`/api/tasks/${state.currentTaskId}/submit`, { method: "POST", body: JSON.stringify({ projectId }) });
    },
    clearCurrent() { state.currentTaskId = ""; }
  };
})();
