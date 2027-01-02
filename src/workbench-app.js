/* 孢子AI 新版工作台：原型界面 + 真实后端接入 */
(() => {
  const LS_TOKEN = "raibbit_auth_token";
  const RADAR_ENABLED = false; // 爆料雷达暂时隐藏（代码保留，改回 true 即恢复）
  const wb$ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtTime = (s) => { const d = new Date(s); if (!s || isNaN(d.getTime())) return String(s || "").slice(0, 16).replace("T", " "); const p = (n) => String(n).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes()); };
  const videoSeconds = (d) => { const n = d?.slides?.length || 0; return Math.round((d?.style === "mini" ? n * 3 : 1.5 + n * 3.4) * 10) / 10; };
  const fmtDay = (s) => { const d = new Date(s); if (!s || isNaN(d.getTime())) return String(s || "").slice(0, 10); const p = (n) => String(n).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); };

  let token = "";
  try { token = localStorage.getItem(LS_TOKEN) || ""; } catch (e) { /* 隐私模式 */ }
  let user = null, access = null;
  let realTasks = [], taskTotal = 0, taskFilter = { topic: "", q: "" };
  let realProjects = [], realAssets = [];
  let hallTabReal = 0;
  let wbGenKind = "bg";
  let authMode = "login";
  let wbTaskTimer = null;
  let wbOrders = [];

  async function wbApi(path, opts = {}) {
    const headers = Object.assign({ "content-type": "application/json" }, opts.headers || {});
    if (token) headers.authorization = "Bearer " + token;
    const r = await fetch(path, { ...opts, headers });
    let j = {};
    try { j = await r.json(); } catch (e) { /* 非 JSON */ }
    if (!r.ok) {
      const busy = [502, 503, 504].includes(r.status);
      const e = new Error(busy ? "服务正在更新或繁忙，请稍后重试" : (j.error || ("HTTP " + r.status)));
      Object.assign(e, j, { status: r.status });
      throw e;
    }
    return j;
  }
  function toast(v) { if (typeof notice === "function") notice(v); }

  /* ---------------------------------------------------------------- 数据 */
  async function loadTasks() {
    try { const r = await wbApi("/api/tasks?scope=market"); realTasks = r.items || []; taskTotal = realTasks.length; }
    catch (e) { realTasks = []; taskTotal = 0; }
  }
  async function loadProjects() {
    if(!user){realProjects=[];return}
    try { const r = await wbApi("/api/studio-v1/works"); realProjects = r.items || []; }
    catch (e) { realProjects = []; }
  }
  async function loadAssets() {
    if(!user){realAssets=[];return}
    const owner=user.id;
    try {const r=await wbApi('/api/studio-v1/images');if(owner===user?.id)realAssets=r.items;}
    catch (e) { realAssets = []; }
  }
  async function loadAccess() {
    if (!token) { access = null; return; }
    try { access = await wbApi("/api/video-access"); } catch (e) { access = null; }
  }
  async function wbRefresh() {
    if (token) {
      try { user = (await wbApi("/api/auth/me")).user; }
      catch (e) {
        if (e.status === 401) { token = ""; user = null; try { localStorage.removeItem(LS_TOKEN); } catch (e2) { /* 隐私模式 */ } }
      }
    } else user = null;
    await Promise.all([loadAccess(), loadTasks(), loadProjects(), loadAssets()]);
    if (page) go(page);
  }

  /* ---------------------------------------------------------------- 账号 */
  function ensureAuthDialog() {
    if (wb$("wbAuth")) return;
    const d = document.createElement("dialog");
    d.id = "wbAuth";
    d.innerHTML = `<div class="between"><b>孢子AI · 账号</b><button type="button" class="small outline" data-a="authclose">关闭</button></div>
      <div class="row" style="margin:12px 0 6px"><button type="button" class="small outline" data-a="authtab" data-mode="login">登录</button><button type="button" class="small outline" data-a="authtab" data-mode="register">注册</button></div>
      <label>用户名<input class="field" id="wbAuthUser" maxlength="24" autocomplete="username" placeholder="2–24 个字符"></label>
      <label>密码<input class="field" id="wbAuthPass" type="password" maxlength="64" autocomplete="current-password" placeholder="至少 6 位"></label>
      <div id="wbAuthMsg" class="fold" style="display:none"></div>
      <button type="button" class="dark full" data-a="authsubmit" id="wbAuthSubmit">登录</button>
      <small>注册即送启动积分。</small>`;
    document.body.appendChild(d);
  }
  function renderAuthDialog() {
    ensureAuthDialog();
    const d = wb$("wbAuth");
    d.querySelectorAll('[data-a="authtab"]').forEach((b) => {
      b.className = "small " + (b.dataset.mode === authMode ? "dark" : "outline");
    });
    wb$("wbAuthSubmit").textContent = authMode === "login" ? "登录" : "注册";
    const msg = wb$("wbAuthMsg"); if (msg) { msg.style.display = "none"; msg.textContent = ""; }
  }
  function openAuth(mode) {
    authMode = mode === "register" ? "register" : "login";
    renderAuthDialog();
    const d = wb$("wbAuth");
    if (!d.open) d.showModal();
    setTimeout(() => wb$("wbAuthUser")?.focus(), 30);
  }
  async function submitAuth() {
    const username = (wb$("wbAuthUser")?.value || "").trim();
    const pwd = wb$("wbAuthPass")?.value || "";
    const msg = wb$("wbAuthMsg");
    const showErr = (t) => { if (msg) { msg.style.display = ""; msg.textContent = t; } };
    if (!username || pwd.length < 6) return showErr("用户名必填，密码至少 6 位");
    const btn = wb$("wbAuthSubmit"); if (btn) btn.disabled = true;
    try {
      const r = await wbApi("/api/auth/" + authMode, { method: "POST", body: JSON.stringify({ username, password: pwd }) });
      token = r.token; user = r.user;
      try { localStorage.setItem(LS_TOKEN, token); } catch (e) { /* 隐私模式 */ }
      wb$("wbAuth")?.close();
      await wbRefresh();
      const next=resume;resume=null;if(next)await next();
      toast(authMode === "login" ? `欢迎回来，${r.user.username}` : `注册成功，${r.user.username}`);
    } catch (e) { showErr(e.message || "操作失败"); }
    finally { if (btn) btn.disabled = false; }
  }
  function wbLogout() {
    wb$('wbLogs')?.close();logState.data=null;logState.q='';logState.epoch++;
    if(wb$('logList'))wb$('logList').replaceChildren();
    releaseQuick();quick=null;online=true;useReference=false;aiPlate=false;artDirection='';
    stopFilm();work=null;homeImg=null;direction='';ref=[];resume=null;page="home";brief="";batch=[];draft="";realAssets=[];
    token = ""; user = null; access = null;
    try { localStorage.removeItem(LS_TOKEN); } catch (e) { /* 隐私模式 */ }
    wb$("wbAcct")?.close();
    wbRefresh(); toast("已退出登录");
  }
  function requireLogin() {
    if (user) return true;
    openAuth("login");
    toast("请先登录或注册（登录后会自动回到当前操作）");
    return false;
  }

  const VA_LABEL = { open: "待支付", review: "待核款", more_info: "待补资料", paid: "已开通" };
  async function openAccount() {
    if (!user) return openAuth("login");
    let d = wb$("wbAcct");
    if (!d) { d = document.createElement("dialog"); d.id = "wbAcct"; document.body.appendChild(d); }
    let html = `<div class="between"><b>账号与积分</b><button type="button" class="small outline" data-a="acctclose">关闭</button></div>
      <p><b>${esc(user.username)}</b>（${user.role === "admin" ? "管理员" : "成员"}）· 余额 <b>${user.credits}</b> 积分${user.isMember ? " · 联盟成员" : " · 未入盟"}</p>`;
    if (user.role === "admin") html += `<div class="fold"><b>视频核款（管理员）</b><div id="wbVaList">读取中…</div><div id="wbVaMsg"></div></div><button type="button" class="outline full" data-a="wbopenlogs">查看运行日志（详细）</button>`;
    html += `<button type="button" class="outline full" data-a="logout">退出登录</button>`;
    d.innerHTML = html;
    if (!d.open) d.showModal();
    if (user.role === "admin") loadVaOrders();
  }
  async function loadVaOrders() {
    const box = wb$("wbVaList"); if (!box) return;
    try {
      const r = await wbApi("/api/admin/video-access/orders");
      wbOrders = r.items || [];
      box.innerHTML = wbOrders.length ? wbOrders.map((o) => {
        const pending = o.state === "review" || o.state === "more_info";
        return `<div class="item" style="flex-wrap:wrap;gap:6px" data-vacode="${esc(o.code)}">
          <small>${esc(o.code)}</small><span class="fill">${esc(o.username || o.uid)} · ${esc(VA_LABEL[o.state] || o.state)} · ${(Number(o.amountFen || 0) / 100).toFixed(2)} 元${o.receipt ? " · 凭据 " + esc(o.receipt) : ""}</span>
          ${pending ? `<input class="field" id="wbRec-${esc(o.code)}" placeholder="微信交易单号/凭据" style="width:170px" /><button type="button" class="primary small" data-a="vareview:${esc(o.code)}:approve">确认到账</button><button type="button" class="outline small" data-a="vareview:${esc(o.code)}:more_info">要补资料</button>` : ""}
        </div>`;
      }).join("") : `<div class="subtle">暂无视频订单。</div>`;
    } catch (e) {
      box.innerHTML = `<div class="subtle">${esc(e.status === 403 ? "当前账号没有核款权限（需服务器开启 RAIBBIT_CAN_RECONCILE=1，且不能审批自己的购买）" : (e.message || "读取失败"))}</div>`;
    }
  }
  async function reviewOrder(code, decision) {
    const msg = wb$("wbVaMsg");
    const body = { decision };
    if (decision === "approve") {
      const rec = (wb$("wbRec-" + code)?.value || "").trim();
      if (!rec) { if (msg) msg.textContent = "请先填写微信交易凭据"; return; }
      Object.assign(body, { amountFen: 990, matchedCode: code, receipt: rec });
    }
    try {
      await wbApi(`/api/admin/video-access/${encodeURIComponent(code)}/review`, { method: "POST", body: JSON.stringify(body) });
      toast(decision === "approve" ? "已确认到账，该账号一个月内不限条数生成" : "已标记为需要补充资料");
      if (page === "admin") { await loadAdmin(); if (page === "admin") renderPage(); } else await loadVaOrders();
    } catch (e) { if (msg) msg.textContent = e.message || "操作失败"; }
  }

  /* ---------------------------------------------------------------- 管理后台（仅管理员） */
  let adminData = null, adminBusy = false;
  async function loadAdmin() {
    if (!user || user.role !== "admin" || adminBusy) return;
    adminBusy = true;
    try {
      const [u, o, w] = await Promise.all([
        wbApi("/api/users").catch((e) => ({ items: [], error: e.message })),
        wbApi("/api/admin/video-access/orders").catch((e) => ({ items: [], error: e.message })),
        wbApi("/api/admin/works").catch((e) => ({ items: [], error: e.message }))
      ]);
      adminData = { users: u.items || [], orders: o.items || [], works: w.items || [], orderError: o.error || "", workError: w.error || "", at: Date.now() };
    } finally { adminBusy = false; }
  }
  const fmtClock = (t) => { if (!t) return ""; const d = new Date(t); const p = (n) => String(n).padStart(2, "0"); return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
  function adminPage() {
    if (!user || user.role !== "admin") return `<div class="box"><div class="fold">仅管理员可进入管理后台。</div></div>`;
    if (!adminData) return `<h1>管理后台</h1><div class="box"><div class="fold">读取中…</div></div>`;
    const { users, orders, works, orderError, workError } = adminData;
    const paid = Object.fromEntries(orders.filter((o) => o.state === "paid").map((o) => [o.uid, o]));
    const pending = orders.filter((o) => o.state === "review" || o.state === "more_info").length;
    const stat = (n, l) => `<div class="box" style="flex:1;min-width:130px;margin:0"><b style="font-size:26px">${n}</b><br><small>${l}</small></div>`;
    const orderRows = orders.length ? orders.map((o) => {
      const todo = o.state === "review" || o.state === "more_info";
      return `<div class="item" style="flex-wrap:wrap;gap:6px" data-vacode="${esc(o.code)}">
        <span class="pill ${o.state === "paid" ? "" : o.state === "review" ? "amber" : ""}">${esc(VA_LABEL[o.state] || o.state)}</span>
        <div class="fill"><b>${esc(o.username || o.uid)}</b> · ${esc(o.code)} · ${(Number(o.amountFen || 0) / 100).toFixed(2)} 元<br><small>${fmtClock(o.updated)}${o.receipt ? " · 凭据 " + esc(o.receipt) : ""}${o.reviewer ? " · 核实人 " + esc(o.reviewer) : ""}</small></div>
        ${todo ? `<input class="field" id="wbRec-${esc(o.code)}" placeholder="微信交易单号/凭据" style="width:170px" /><button type="button" class="primary small" data-a="vareview:${esc(o.code)}:approve">核实到账并开通</button><button type="button" class="outline small" data-a="vareview:${esc(o.code)}:more_info">要补资料</button>` : ""}
      </div>`;
    }).join("") : `<div class="fold">${esc(orderError || "暂无收款请求。")}</div>`;
    const workRows = works.length ? works.map((w) => {
      const status = w.error ? "失败" : (w.version && w.delivered === w.version) ? "已完成" : w.version ? "制作中" : "草稿";
      return `<div class="item"><div class="fill"><b>${esc(w.title || w.angle || "未命名")}</b> · ${esc(w.username)}<br><small>${esc(w.id)} · ${esc(w.output)}${w.angle ? " · 角度：" + esc(w.angle) : ""}${w.error ? " · " + esc(w.error) : ""} · v${w.version}${w.delivered ? " / 成片v" + w.delivered : ""} · ${fmtClock(w.savedAt)}</small></div><span class="pill ${status === "失败" ? "amber" : ""}">${status}</span></div>`;
    }).join("") : `<div class="fold">${esc(workError || "暂无用户作品。")}</div>`;
    const userRows = users.map((u) => `<div class="item"><div class="fill"><b>${esc(u.username)}</b>${u.role === "admin" ? ' <span class="pill">管理员</span>' : ""}<br><small>${esc(u.id)} · ${u.credits} 积分 · ${paid[u.id] ? "已解锁" : "未解锁"}</small></div></div>`).join("");
    return `<div class="between wrap"><h1>管理后台</h1><div class="row wrap">${act("刷新", "wbAdminRefresh", "outline small")}${act("运行日志", "wbopenlogs", "outline small")}</div></div>
      <p class="muted mb">仅管理员可见。收款核款、用户作品与账号概览。</p>
      <div class="row wrap" style="margin-bottom:14px">${stat(users.length, "用户")}${stat(Object.keys(paid).length, "已解锁")}${stat(pending, "待核款")}${stat(works.length, "作品")}</div>
      <section class="box"><div class="between wrap"><h2>收款与核款请求</h2><small>用户付款后请在微信备注里写账号名，核对到账后点「核实到账并开通」</small></div>
      ${orderRows}<div id="wbVaMsg" class="muted"></div></section>
      <section class="box" style="margin-top:16px"><div class="between wrap"><h2>用户作品</h2><small>共 ${works.length} 条</small></div>${workRows}</section>
      <section class="box" style="margin-top:16px"><div class="between wrap"><h2>账号</h2><small>共 ${users.length} 个</small></div>${userRows}</section>`;
  }

  /* ---------------------------------------------------------------- 视频权益 / 收款 */
  accessLabel = function () {
    if (!user) return "首条免费 · 含返修";
    if (!access) return "视频制作 · 权益";
    if (access.plan === "unlimited") {
      const until = access.paidUntil ? fmtDay(access.paidUntil) : "";
      return `已解锁 · 本月不限条数${until ? '（至 ' + until + '）' : ''}`;
    }
    const st = access.order && access.order.state;
    if (st === "review" || st === "more_info") return "待核款 · 查看进度";
    if (access.trialState === "used") return "首条可返修 · 解锁更多";
    if (access.trialState === "reserved") return "首条制作中 · 含返修";
    return "首条免费 · 含返修";
  };
  openPayment = async function (resume = "") {
    pause(); payResume = resume;
    if (!requireLogin()) return;
    const d = wb$("pay");
    let html = `<div class="between"><b>孢子AI · 视频制作</b><button type="button" class="small outline" data-a="payclose">关闭</button></div>`;
    try {
      access = await wbApi("/api/video-access");
      if (access.plan !== "unlimited" && !access.order) {
        access = await wbApi("/api/video-access/orders", { method: "POST", body: "{}" });
      }
      const order = access.order;
      if (access.plan === "unlimited") {
        const until = access.paidUntil ? fmtDay(access.paidUntil) : "";
        html += `<h2>已解锁 · 一个月内不限条数</h2><p>该账号已核款开通，${until ? '有效期至 ' + esc(until) + '，' : ''}一个月内视频不限制作条数。</p>`;
      } else if (order && (order.state === "review" || order.state === "more_info")) {
        html += `<h2>已提交，等待核款</h2><p>请勿重复支付。核对到账记录后，一个月内视频不限制作条数。</p><div class="fold">订单号　${esc(order.code)}<br>¥9.90　·　一个月不限条数　·　${order.state === "more_info" ? "需补充资料" : "待核款"}</div><p>你仍可继续返修首条视频。</p>`;
      } else {
        html += `<h2>¥9.90 开通一个月 · 不限条数生成</h2><p>${access.trialState === "used" ? "首条视频仍可免费返修。开通后一个月内不限条数制作视频。" : "首条视频免费制作，包含返修。开通后一个月内不限条数制作视频，到期可再次开通。"}</p><div class="price">¥9.90 / 月</div><img alt="微信收款二维码" width="218" height="218" src="{{PAY_QR}}"><div class="wxline">微信扫码支付　·　一个月内不限条数</div><p>付款时请在<strong>备注</strong>里填写你的账号名：<b>${esc(user.username)}</b>（订单号 ${esc(order.code)}）。支付后点下方按钮提交核款，管理员核实到账后开通。</p><div class="warn">请核对收款方与金额后再付款；提交核款不会直接开通，需管理员手动核实到账。权益自核款到账日起 30 天内有效，到期后需重新开通。</div><button type="button" class="dark full" data-a="payreport">我已付款，提交核款</button>`;
      }
      if (access.trialState === "used" && access.plan !== "unlimited") html += `<button type="button" class="outline full" data-a="payrevise">回到我的作品</button>`;
      html += `<small>核款通过后刷新页面即可继续制作；如已付款请保留付款凭据。</small>`;
    } catch (e) { html += `<p class="warn">${esc(e.message || "读取权益失败")}</p>`; }
    d.innerHTML = html; if (!d.open) d.showModal();
  };
  payAction = async function (id) {
    if (id === "payview") return openPayment();
    if (id === "payclose") { wb$("pay")?.close(); return; }
    if (id === "payrevise") { wb$("pay")?.close(); go("works"); return; }
    if (id === "payreport") {
      try {
        access = await wbApi("/api/video-access");
        if (!access.order) access = await wbApi("/api/video-access/orders", { method: "POST", body: "{}" });
        const code = access.order.code;
        access = await wbApi(`/api/video-access/orders/${encodeURIComponent(code)}/reported`, { method: "POST", body: "{}" });
        await openPayment(payResume);
        toast("已提交核款申请，等待核款，请勿重复支付");
      } catch (e) { toast(e.message || "提交失败"); }
    }
  };

  /* ---------------------------------------------------------------- 视图 */
  const COUNTS = [1, 2, 4, 8, 16, 32];
  const countOptions = (sel) => COUNTS.map((n) => `<option ${n === sel ? 'selected' : ''} value="${n}">${n} 条</option>`).join("");
  const renderNav = function () {
    const items = [["home", "home"], ...(RADAR_ENABLED ? [["tasks", "news"]] : []), ["works", "folder"], ["assets", "photo"], ...(user && user.role === "admin" ? [["admin", "folder"]] : [])];
    wb$("nav").innerHTML = `<div class="logo"><img class="wb-mark" alt="" src="{{MARK_DARK}}"><span>孢子AI</span></div>` +
      act("新建作品", "new", "primary new", "plus") +
      items.map(([id, ic], i) => (i === (RADAR_ENABLED ? 2 : 1) ? '<hr class="navsep">' : '') + act(names[id], id, page === id ? "active" : "", ic)).join("") +
      `<div class="foot">${user ? `已登录：${esc(user.username)}<br>${user.role === "admin" ? "管理员" : "成员"} · ${user.credits} 积分` : "未登录 · 登录后可保存作品与制作视频"}<br><button type="button" class="linkBtn" data-a="${user ? "acct" : "login"}">${user ? "账号 / 退出" : "登录 / 注册"}</button>${user && user.role === "admin" ? ` · <button type="button" class="linkBtn" data-a="wbopenlogs">运行日志</button>` : ""}</div>`;
  };
  const renderTop = function () {
    wb$("top").innerHTML = `<b>${names[page] || ""}</b><div class="row"><span class="wb-user">${user ? esc(user.username) + " · " + user.credits + " 积分" : "游客"}</span>${act(accessLabel(), "payview", "licenseBtn")}</div>`;
  };
  function renderPage() {
    if(page==='quick')return showQuick();
    if(page==="film")return refreshFilm();
    const views = { home, assets, editor, works, tasks: hall, admin: adminPage };
    wb$("page").innerHTML = views[page]();
    if (page === "editor") { paint(); minis(); setscene(); }
  }
  /* 地址栏记住当前视图：刷新作品页仍停在原作品，而不是弹回首页 */
  const hashRoute = () => { try { return decodeURIComponent(location.hash.replace(/^#\/?/, '')); } catch (e) { return ''; } };
  function setHash(v) {
    const want = v ? '#/' + v : '';
    if (location.hash === want) return;
    try { history.replaceState(null, '', location.pathname + location.search + want); } catch (e) { location.hash = want; }
  }
  function routeHash(k) {
    if (k === 'quick') setHash(quick?.id ? 'work/' + quick.id : '');
    else if (k === 'film') setHash(work?.id ? 'work/' + work.id : 'editor');
    else setHash(k === 'home' ? '' : k);
  }
  async function openRoute(h) {
    const m = /^work\/(film_[a-f0-9]{24})$/.exec(h || '');
    if (m) {
      if (!user) return go('home');
      if (page === 'quick' && quick?.id === m[1]) return;
      try { await openProject(m[1]); } catch (e) { toast(e.message || '作品无法打开'); go('home'); }
      return;
    }
    if (['works', 'assets', 'admin'].includes(h)) return go(h);
  }
  window.addEventListener('hashchange', () => { openRoute(hashRoute()); });
  go = function (k) {
    if(page==='film'&&k!=='film'&&work?.dirty&&!work.busy&&!confirm("还有未保存的修改，确定离开吗？"))return;
    releaseQuick();
    stopFilm();
    if(k==='editor'&&mode===0)return openGeneration(sample);
    if(k==='film'&&!work)k='home';
    if(k==='admin'&&(!user||user.role!=='admin')){toast('仅管理员可进入管理后台');k='home'}
    if(!RADAR_ENABLED&&k==='tasks')k='home';
    if(k==='batch')k='home';
    pause(); page = k;
    routeHash(k);
    renderNav(); renderTop();
    renderPage();
    window.scrollTo(0, 0);
    if(k==='works'||k==='home')refreshList(k);
    if(k==='assets')loadAssets().then(()=>{if(page==='assets')renderPage()});
    if(k==='tasks')loadAccess().then(()=>{if(page==='tasks'){renderNav();renderTop();renderPage()}});
    if(k==='admin')loadAdmin().then(()=>{if(page==='admin')renderPage()});
  };

  let listTimer;
  async function refreshList(k){
    clearTimeout(listTimer);if(!user||k!=='works')return;
    await loadProjects();if(page!==k)return;
    renderPage();if(realProjects.some(p=>p.job))listTimer=setTimeout(()=>refreshList(k),2500);
  }
  home = function () {
    if (!Array.isArray(batch)) batch = [];
    for (const row of batch) if (row.id) {
      const state = realProjects.find(p => p.id === row.id);
      if (state) { row.status = state.job ? (state.job.phase === 'queued' ? '已排队' : '制作中') : state.delivered === state.version ? '已完成' : state.error ? '失败' : '待重试'; row.note = state.error || '' }
    }
    const unlocked = access && access.plan === "unlimited";
    const isSample = brief === sample && mode===0;
    const stale=batch.length&&batchTopic!==String(brief||"").trim();
    return `<section id="home"><div class="hero"><h1>${['想做一批什么视频？','今天想讲清什么？','这张封面要讲什么？'][mode]}</h1><p>${['从选题到成片，附独立封面和资料出处。','自动排成一组长图，逐页预览和保存。','输入选题，自动提炼标题并排成竖版海报。'][mode]}${unlocked ? "本月已解锁 · 不限条数生成。" : "首条免费，返修也免费。"}</p>
      <div class="box compose"><div class="tabs">${modes.map((v, i) => act(v, "mode" + i, mode === i ? "on" : "", ["play", "news", "photo"][i])).join("")}</div>
      <textarea id="brief" aria-label="选题或原文" autocomplete="off" placeholder="输入选题和要求，或直接粘贴原文。例如，为什么同一条队，换到旁边就慢了？">${E(brief)}</textarea>
      ${ref.length ? `<div class="sourceLine">已选 ${ref.length} 份创作素材${homeImg||opts().background?' · 已选底图':''}${opts().logo?' · 已选 Logo':''}</div>` : ""}
      <div class="tools"><div class="row">${act(homeImg?'更换底图':'上传底图','fxHome','outline small','photo')}${homeImg?act('移除','fxHomeClear','small'):''}${mode===0?`<label class="batchCount">视频生成数量 <select id="batchCount" aria-label="视频生成数量">${countOptions(batchCount)}</select></label><select id="speed" aria-label="视频长度"><option value="12">约 15 秒 · 4 幕</option><option ${speed===9?'selected':''} value="9">约 12 秒 · 3 幕</option></select><select id="videoStyle" aria-label="画面风格"><option value="auto" ${videoStyle==='auto'?'selected':''}>智能直写</option><option value="classic" ${videoStyle==='classic'?'selected':''}>经典图解模板</option><option value="mini" ${videoStyle==='mini'?'selected':''}>极简卡片（旧版）</option></select>`:''}${RADAR_ENABLED?act('爆料雷达','rdhere','small','news'):''}</div>
      <div class="row wrap">${act(isSample?["预览样片","预览图文","预览封面"][mode]:batchCount>1?(batchAnglesBusy?'正在拆解…':`拆解并生成 · ${batchCount} 条`):labels[mode],"start","primary","next")}${mode===0&&batchCount>1?act(batch.length&&!stale?'重新拆解角度':'拆解角度','wbBatchAngles','outline'):''}${act('添加素材 / Logo','assets','outline small','plus')}</div></div>
      <small>${batchCount>1?'先拆解角度再按数量并发生成，关闭页面后后台继续处理。':'封面由 MiniMax 根据标题和分镜要点生成'}</small>${searchControl()}<details class="extras"><summary>更多选项</summary><input class="field" id="fxDirection" maxlength="1000" aria-label="创作要求" placeholder="补充风格、受众或表达要求" value="${esc(direction)}">
      <input class="field" id="artDirection" maxlength="360" aria-label="封面风格" value="${esc(artDirection)}" placeholder="封面风格，例如，微距摄影，暖色逆光">
      ${mode===2?'':'<label><input id="aiPlate" type="checkbox" '+(aiPlate?'checked':'')+'> 没有底图时，用 MiniMax 另生成一张无字底图</label><br>'}
      ${ref.some(x=>x.role>=2)?'<label><input id="useReference" type="checkbox" '+(useReference?'checked':'')+'> 我有授权，同意将最后一张人物或风格参考图发给 MiniMax 制作封面</label>':'<small>可添加人物或风格参考图，Logo 会原样叠加</small>'} ${act('添加素材','assets','outline small','plus')}</details></div>
      <input type="file" accept="image/png,image/jpeg,image/webp" hidden id="fxHomeFile">
      ${batch.length?`<div class="box" style="margin-top:16px"><div class="between wrap"><h2>${E(batchTopic)}　·　${batch.length} 个角度</h2><small>已完成 ${batch.filter(x=>x.status==="已完成").length}${stale?'　·　选题已改动，重新拆解后生效':''}</small></div>${batch.map((r,i)=>`<div class="item"><small>${String(i+1).padStart(2,'0')}</small><div class="fill"><b>${E(r.name)}</b><br><small>${E(r.angle||"")}</small>${r.note?`<br><small>${E(r.note)}</small>`:''}</div><span class="pill ${r.status==="失败"?"amber":""}">${r.status}</span><button type="button" class="outline small" data-a="${r.id?'wbopenproj:'+esc(r.id):'wbBatchGen:'+i}">${r.id?'查看':'生成'}</button></div>`).join('')}</div>`:''}
      <div class="quick">${act("试试论文示例","sample")} · ${act("素材库","assets")}</div></div>
      <h2>继续创作</h2>${workRows()}</section>`;
  };
  workRows = function () {
    const list = user ? realProjects : [];
    const rows = list.slice(0, 4).map((p) => `<div class="item"><div class="tile">${icon("play")}</div><div class="fill"><b>${E(p.name || "未命名工程")}</b><br><small>${p.output==='cover'?'封面':p.output==='carousel'?p.slides+' 页图文':(p.slides||0)+' 幕视频'} · ${esc(fmtTime(p.savedAt))}</small></div><span class="pill">作品</span><button type="button" class="outline" data-a="wbopenproj:${esc(p.id)}">${p.quick?'查看作品':'继续编辑'}</button></div>`).join("");
    return rows || `<div class="fold">${user ? "还没有作品，在上方输入选题开始制作吧。" : "登录后查看你的作品。"}</div>`;
  };
  works = function () {
    const list = user ? realProjects : [];
    const rows = list.map((p) => `<div class="item"><div class="tile">${icon("play")}</div><div class="fill"><b>${E(p.name || "未命名工程")}</b><br><small>${p.output==='cover'?'封面':p.output==='carousel'?p.slides+' 页图文':(p.slides||0)+' 幕视频'} · ${esc(fmtTime(p.savedAt))}${p.headline1 ? " · " + E(p.headline1) : ""}</small></div><span class="pill">${p.legacy?"旧稿导入":p.job?(p.job.phase==="queued"?"排队中":"制作中"):(p.output&&p.output!=="video"?p.printVersion:p.delivered)===p.version?"可下载":p.error?"待重试":"草稿"}</span><button type="button" class="outline" data-a="wbopenproj:${esc(p.id)}">${p.quick?'查看作品':'继续编辑'}</button>${p.legacy?'':act('删除','wbdelproj:'+esc(p.id),'outline')}</div>`).join("");
    return `<h1 class="title">我的作品</h1><div class="box">${rows || `<div class="fold">${user ? "还没有保存的作品。在首页输入选题，生成后会自动保存在这里。" : "登录后查看你的作品。"}</div>`}</div>`;
  };
  assets = function () {
    const lib=realAssets.map((id,i)=>`<div class="item"><img class="thumb" alt="" data-private="${esc(id)}"><div class="fill">个人素材 · ${i+1}</div>${act('作底图','wbUse:'+id,'outline small')}${act('作 Logo','wbLogo:'+id,'outline small')}${act('人物参考','wbPerson:'+id,'outline small')}${act('风格参考','wbStyle:'+id,'outline small')}</div>`).join('');
    queueMicrotask(async()=>{
      for(const el of document.querySelectorAll('[data-private]')){
        if(!el.isConnected)return;
        try{const blob=await fetchFile('/images/'+el.dataset.private),url=URL.createObjectURL(blob);el.onload=el.onerror=()=>URL.revokeObjectURL(url);el.src=url}catch{el.alt='暂不可用'}
      }
    });
    const mine = ref.map((r, i) => `<div class="item"><img class="thumb" alt="" src="${r.url}"><div class="fill">${E(r.name)}</div><select data-ref="${i}" aria-label="素材用途">${["Logo 原样叠加", "底图", "人物参考", "风格参考"].map((x, j) => `<option ${j === r.role ? "selected" : ""} value="${j}">${x}</option>`).join("")}</select>${act("移除", "del" + i, "outline")}</div>`).join("");
    return `<h1>为画面准备素材</h1><p class="muted mb">Logo 按原图叠加；素材上传后保存在服务端，可在作品中使用。</p>
      <section class="box"><div class="between wrap"><h2>素材库</h2><div class="row wrap">${act("生成底图","wbGenBg","outline small","photo")}${act("生成 Logo","wbGenLogo","outline small","plus")}${act("上传图片", "wbupload", "primary", "up")}</div></div>
        <div id="wbGenBox" class="fold" style="display:none;margin-bottom:10px">
          <b id="wbGenTitle">生成素材</b><input class="field" id="wbGenBrief" maxlength="240" placeholder="底图题材或 Logo 风格要求，例如：深蓝科技感 / 线稿蘑菇图标" style="margin-top:8px">
          <div class="row wrap" style="margin-top:8px"><button type="button" class="dark small" data-a="wbGenSubmit">${icon('next')}开始生成</button><small id="wbGenMsg">生成后自动存入素材库，可直接设成底图或 Logo</small></div>
        </div>
        ${lib || `<div class="fold">还没有服务端素材。上传 PNG / JPG / WebP 图片，或点上方「生成底图 / 生成 Logo」。</div>`}</section>
      <section class="box" style="margin-top:18px"><div class="between wrap"><h2>本次创作（底图和 Logo 会写入视频）</h2>${act("添加本地图片", "upload", "outline", "up")}</div>${mine || `<div class="fold">未添加本地素材。样片可直接用代码图形预览。</div>`}</section>`;
  };
  hall = function () {
    const unlocked = user && (access?.plan === "unlimited" || user.role === "admin");
    let html = `<h1>爆款雷达</h1><p class="muted mb">持续抓取并提炼全网爆款情报：信源筛选、角度拆解、导出。解锁视频制作权益后可用。</p>`;
    if (!user) return html + `<div class="box"><div class="fold">登录并解锁后可使用爆款雷达。</div><div class="row wrap">${act("登录 / 注册", "login", "primary")}</div></div>`;
    if (!unlocked) {
      const pending = access?.order && ["review", "more_info"].includes(access.order.state);
      return html + `<div class="box"><div class="between wrap"><h2>爆款雷达 · 付费解锁</h2><span class="pill amber">未解锁</span></div>
        <div class="fold">爆款雷达随视频月度权益开放。${pending ? "你已提交核款申请，管理员核实到账后自动开通。" : "¥9.90 / 月，一个月内不限条数制作视频（雷达入口暂未开放）。"}</div>
        <div class="row wrap">${act(pending ? "查看核款进度" : "立即解锁", "payview", "primary")}</div></div>`;
    }
    return html + `<div class="box"><div class="between wrap"><h2>爆料雷达</h2>${act("打开完整雷达", "wbradar", "dark", "news")}</div><p class="subtle">爆款雷达保留原有全部能力（信源、筛选、角度发布、导入导出）。点击后在新版工作台内嵌入打开。</p></div>`;
    clearTimeout(batchTimer);
    if(batch.some(r=>r.id&&['已排队','制作中'].includes(r.status)))batchTimer=setTimeout(async()=>{await loadProjects();if(page==='home')renderPage()},2500);
  };
  studioRights = function () {
    return `<div class="license"><div><b>${esc(accessLabel())}</b><br><small>图文或封面预览，切换至短视频可编辑完整分镜。</small></div><div class="row wrap">${act("切换到短视频", "wbsamplegen", "dark small")}</div></div>`;
  };

  /* 管理员的完整爆料雷达仍保留旧入口 */
  function openStudioFrame(url) {
    let wrap = wb$("wbFrame");
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.id = "wbFrame";
      wrap.style.cssText = "position:fixed;inset:0;z-index:9999;background:#f8f8f5;display:flex;flex-direction:column";
      wrap.innerHTML = `<div style="height:46px;display:flex;align-items:center;gap:12px;padding:0 14px;background:#fff;border-bottom:1px solid #e5e6e0;flex-shrink:0"><button type="button" class="outline small" data-a="wbcloseframe">← 返回工作台</button><b>孢子AI · 制作台</b><span style="margin-left:auto;font-size:12px;color:#646762">请保持页面开启，生成完成后可在「我的作品」查看</span></div><iframe id="wbFrameIframe" style="flex:1;width:100%;border:0;background:#0c1110" allow="clipboard-write"></iframe>`;
      document.body.appendChild(wrap);
    }
    wrap.style.display = "flex";
    wb$("wbFrameIframe").src = url;
    document.body.style.overflow = "hidden";
  }
  async function closeStudioFrame() {
    const wrap = wb$("wbFrame"); if (!wrap) return;
    const f = wb$("wbFrameIframe"); if (f) f.src = "about:blank";
    wrap.style.display = "none";
    document.body.style.overflow = "";
    await Promise.all([loadAccess(), loadProjects(), loadAssets()]);
    if (page && page !== "editor") go(page); else if (page) go(page);
  }
  async function claimTask(id) {
    if (!requireLogin()) return;
    try {
      const r = await wbApi(`/api/tasks/${encodeURIComponent(id)}/claim`, { method: "POST", body: "{}" });
      user = r.user || user;
      toast(r.charged ? `已认领，扣除 ${r.charged} 积分入盟` : "任务已认领");
      await wbRefresh();
    } catch (e) { toast(e.message || "认领失败"); }
  }
  async function genTask(id) {
    const t = realTasks.find((x) => x.id === id);
    if (!t) return;
    if (!user) return returnAfterLogin(()=>genTask(id));
    const text = [t.title, t.angleTitle ? "角度：" + t.angleTitle : "", t.summary || ""].filter(Boolean).join("\n");
    await loadAccess();
    if(access?.plan!=="unlimited"&&access?.trialState==="used")return openPayment();
    if(online&&!t.locked&&!confirm('将从该选题前 240 字提取检索词发送至搜索服务。取消后可在首页关闭联网。'))return;
    if(t.locked)return toast("请先认领并查看原始材料");
    await openGeneration(text,[t.sourceName,t.date].filter(Boolean).join(" · "),t.url||"");
  }
  async function delProject(id) {
    if (!requireLogin()) return;
    if (!confirm("确定删除这个作品？删除后无法恢复。")) return;
    try { await wbApi(`/api/studio-v1/works/${encodeURIComponent(id)}`, { method: "DELETE" }); toast("作品已删除"); await loadProjects(); go("works"); }
    catch (e) { toast(e.message || "删除失败"); }
  }
  async function handleStart() {
    if (!String(brief || "").trim()) return toast("先填一段材料");
    if (brief === sample && mode===0) return go("editor");
    if(!user)return returnAfterLogin(handleStart);
    if(brief.length>8000)return toast('原文超过8000字，请先摘取核心段落');
    if (!requireLogin()) return;
    await loadAccess();
    if(mode===0&&access?.plan!=="unlimited"&&access?.trialState==="used")return openPayment();
    if(page==='home'){
      if(mode===0&&batchCount>1){await batchAll();return}
      await openGeneration(brief);
    }
  }
  let batchTimer,sendingBatch=false,batchKey='',batchFingerprint='',batchCount=1,batchTopic='',batchAnglesBusy=false;
  // One topic becomes up to 32 works; each work gets the same topic and its own angle as the
  // creative direction, so the evidence base stays shared while the stories differ.
  const angleDirection=r=>'只做这一个角度「'+r.name+'」：'+r.angle+' 不要展开其他角度。';
  async function resolveAngles(force=false){
    const topic=String(brief||"").trim();
    if(!topic)throw Error('先填写一个选题');
    if(!user)throw Error('请先登录');
    if(!force&&batch.length&&batchTopic===topic&&batch.length===batchCount&&!batch.some(r=>r.id))return batch;
    batchAnglesBusy=true;if(page==='home')renderPage();
    try{
      const r=await api('/angles',{brief:topic,count:batchCount,direction});
      batch=(r.angles||[]).map((a,i)=>({id:'',name:a.title,angle:a.brief,status:'待生成',note:''}));
      if(!batch.length)throw Error('没有拆出可用的角度，请重试');
      batchTopic=topic;
      return batch;
    }finally{batchAnglesBusy=false;if(page==='home')renderPage()}
  }
  async function batchAll(){
    if(!user)return returnAfterLogin(batchAll);
    if(sendingBatch)return;
    await loadAccess();if(access?.plan!=="unlimited")return openPayment();
    sendingBatch=true;
    try{
      const rows=await resolveAngles(),topic=String(brief||"").trim();
      const data={web:online,direction,...artOptions(),style:videoStyle,slides:Array.from({length:speed/3},blank)};
      const images={bg:homeImg||opts().background,logo:opts().logo,reference:useReference?ref.filter(x=>x.role>=2).at(-1)?.img:null};
      const list=rows.map(r=>({brief:topic,direction:angleDirection(r),name:r.name}));
      const fingerprint=JSON.stringify([list,data,images.bg?.src,images.logo?.src,images.reference?.src]);
      if(fingerprint!==batchFingerprint){batchKey=randomId();batchFingerprint=fingerprint}
      await storeImages({draft:data,images});
      const r=await api('/batch',{draft:data,rows:list,requestId:batchKey});
      batch=r.items.map((v,i)=>({...rows[i],id:v.id||'',status:v.id?'已排队':'失败',note:v.error||''}));
      await loadProjects();if(page==='home')renderPage();
    }catch(e){toast(e.message||'提交失败，请稍后重试')}finally{sendingBatch=false;if(page==='home')renderPage()}
  }
  async function batchCheck(){
    try{
      if(!requireLogin())return;
      const rows=await resolveAngles();
      batch[0].status='待试做';batch[0].note='正在制作台试做首条';
      await openGeneration(String(brief||"").trim(),"","",batch[0],rows[0]);
    }catch(e){toast(e.message||'拆解失败，请重试')}
  }

  /* ---------------------------------------------------------------- 事件 */
  document.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-a]");
    if (!el) return;
    const id = el.dataset.a;
    if(/^del[0-9]+$/.test(id))useReference=false;
    const ours = /^(pay|login|acct|logout|auth|new$|sample$|clear$|start$|rdhere$|wbh[01]$|wb|vareview:|assets$|upload$|del[0-9]+$)/.test(id);
    if (!ours) return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    try {
      if (id === "payview") await payAction("payview");
      else if (id.startsWith("pay")) await payAction(id);
      else if (id === "login") openAuth("login");
      else if (id === "acct") await openAccount();
      else if (id === "logout") wbLogout();
      else if (id === "acctclose") wb$("wbAcct")?.close();
      else if (id === "authclose") {resume=null;wb$("wbAuth")?.close();}
      else if (id === "authtab") { authMode = el.dataset.mode === "register" ? "register" : "login"; renderAuthDialog(); }
      else if (id === "authsubmit") await submitAuth();
      else if (id === "new") { online=true;useReference=false;aiPlate=false;artDirection='';direction="";homeImg=null;ref=[];linkedBrief = null; brief = ""; batch=[];batchTopic='';batchCount=1; mode = 0; go("home"); setTimeout(() => wb$("brief")?.focus(), 60); }
      else if (id === "sample") { linkedBrief = null; brief = sample; go("home"); }
      else if (id === "clear") { linkedBrief = null; brief = ""; go("home"); setTimeout(() => wb$("brief")?.focus(), 60); }
      else if (id === "start") await handleStart();
      else if (id === "rdhere") { if (RADAR_ENABLED) go("tasks"); }
      else if (id === "wbh0") { hallTabReal = 0; go("tasks"); }
      else if (id === "wbh1") { hallTabReal = 1; go("tasks"); }
      else if (id === "wbradar") { if (!RADAR_ENABLED) return toast("爆款雷达暂未开放"); if (!(user && (access?.plan === "unlimited" || user.role === "admin"))) return toast("解锁后可用爆款雷达"); openStudioFrame("/classic?embed=1&view=radar"); }
      else if (id.startsWith("wbclaim:")) await claimTask(id.slice(8));
      else if (id.startsWith("wbgen:")) await genTask(id.slice(6));
      else if (id.startsWith("wbopenproj:")) await openProject(id.slice(11));
      else if (id.startsWith("wbdelproj:")) await delProject(id.slice(10));
      else if(/^wb(Use|Logo|Person|Style):/.test(id)){
        const key=id.split(':')[1],blob=await fetchFile('/images/'+key),img=await localImage(blob);
        img.savedId=key;
        if(id.startsWith('wbUse:'))homeImg=img;
        else{
          const role=id.startsWith('wbLogo:')?0:id.startsWith('wbPerson:')?2:3;
          if(role>=2)useReference=false;
          ref.push({img,url:URL.createObjectURL(blob),name:['已选 Logo','','人物参考','风格参考'][role],role});
        }
        go('home');
      }
      else if (id === "wbupload") wb$("wbPick")?.click();
      else if (id === "upload") wb$("wbPick")?.click();
      else if (id === "wbGenBg" || id === "wbGenLogo") {
        const kind = id === "wbGenBg" ? "bg" : "logo";
        if(!requireLogin())return;
        const box=wb$("wbGenBox");if(box)box.style.display="";
        const t=wb$("wbGenTitle"),m=wb$("wbGenMsg"),f=wb$("wbGenBrief");
        if(t)t.textContent=kind==="bg"?"生成底图（9∶16 无字背景）":"生成 Logo（自动抠底）";
        if(m)m.textContent=kind==="bg"?"填写画面题材与视觉风格，生成后自动存进素材库":"填写品牌名或风格要求（可留空），生成后自动抠底并存进素材库";
        if(f){f.value=kind==="bg"?(brief||"").slice(0,120).trim():"";f.placeholder=kind==="bg"?"例如：深蓝科技感、暖白纸纹、科普图解":"例如：线稿蘑菇、 spore 极简图标"}
        wbGenKind=kind;
      }
      else if (id === "wbGenSubmit") {
        if(!requireLogin())return;
        const msg=wb$("wbGenMsg"),btn=wb$("page").querySelector('[data-a="wbGenSubmit"]');
        if(msg)msg.textContent="正在生成，请稍候…";if(btn)btn.disabled=true;
        try{
          const r=await api('/images/generate',{kind:wbGenKind,brief:wb$("wbGenBrief")?.value||""});
          await loadAssets();
          const blob=await fetchFile('/images/'+r.id),img=await localImage(blob);
          img.savedId=r.id;
          const role=wbGenKind==="logo"?0:1;
          ref.push({img,url:URL.createObjectURL(blob),name:wbGenKind==="logo"?"AI 生成 Logo":"AI 生成底图",role});
          if(role===1)homeImg=img;
          go("assets");
          toast(wbGenKind==="logo"?"Logo 已生成并加入本次创作":"底图已生成并设为当前底图");
        }catch(e){if(e.status===402)return openPayment();if(msg)msg.textContent=e.message||"生成失败";toast(e.message||"生成失败")}
        finally{if(btn)btn.disabled=false}
        return;
      }
      else if (id === "assets") go("assets");
      else if (/^del[0-9]+$/.test(id)) { const gone = ref.splice(+id.slice(3), 1)[0]; if (gone?.url) URL.revokeObjectURL(gone.url); go("assets"); }
      else if (id === "wbcloseframe") await closeStudioFrame();
      else if (id === "wbopenlogs") openLogs();
      else if (id === "wbAdminRefresh") { await loadAdmin(); if (page === "admin") renderPage(); }
      else if (id === "wbsamplegen") {
        const d=BitFilm.example(speed);d.title=titles[title];
        d.slides.forEach((v,i)=>{const j=speed===9&&i===2?3:i;if(JSON.stringify(shots[j])!==JSON.stringify(LetterMovie.shots[j])){v.head=shots[j].lines.join("\n");v.body=shots[j].copy}});
        mode=0;enter(d,{sample:true},{bg:homeImg||opts().background,logo:opts().logo});
      }
      else if(id==="wbBatchAll")await batchAll();
      else if (id === "wbBatchCheck") await batchCheck();
      else if (id === "wbBatchAngles") { if(!requireLogin())return; try{await resolveAngles(true)}catch(e){toast(e.message||'拆解失败，请重试')} }
      else if (id.startsWith("wbBatchGen:")) { const i = Number(id.slice("wbBatchGen:".length)); const r = batch[i]; if (!r) return; if (!requireLogin()) return; r.status = "制作中"; r.note = "已在制作台打开"; await openGeneration(String(brief||"").trim(),"","",r,r); }
      else if (id.startsWith("vareview:")) { const p = id.split(":"); await reviewOrder(p[1], p[2]); }
    } catch (err) { toast(err.message || "操作失败"); }
  }, true);

  document.addEventListener("input", (e) => {
    if (e.target.id === "brief") {
      const b = document.querySelector('[data-a="start"]');
      if (b) b.innerHTML = (brief === sample && mode===0 ? "预览样片" : (mode===0&&batchCount>1?(batchAnglesBusy?'正在拆解…':`拆解并生成 · ${batchCount} 条`):labels[mode])) + icon("next");
    }
    if (e.target.id === "wbTaskKw") {
      taskFilter.q = e.target.value;
      const pos = e.target.selectionStart;
      clearTimeout(wbTaskTimer);
      wbTaskTimer = setTimeout(() => {
        go("tasks");
        const el = wb$("wbTaskKw"); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (e2) { /* 忽略 */ } }
      }, 260);
    }
  });
  document.addEventListener("change", async (e) => {
    if (e.target.id === "batchCount") { batchCount=COUNTS.includes(+e.target.value)?+e.target.value:1; if(batch.length&&!batch.some(r=>r.id)){batch=[];batchTopic=''} go("home"); return; }
    if (e.target.id === "wbTaskTopic") { taskFilter.topic = e.target.value; go("tasks"); }
    if (e.target.id === "wbPick") {
      const f = e.target.files?.[0]; e.target.value = "";
      if (!f) return;
      try {
        if(!requireLogin())return;
        const img=await localImage(f);
        const url=URL.createObjectURL(f);
        const holder={draft:{},images:{bg:img}};
        await storeImages(holder);
        img.savedId=holder.draft.bg;
        await loadAssets();
        const role=!ref.some(x=>x.role===0)?0:!ref.some(x=>x.role===1)?1:3;
        ref.push({img,url,name:f.name,role});
        if(role===1)homeImg=null;
        go("assets");
      } catch (err) { toast(err.message || "上传失败"); }
    }
  });

  // Native video editor. The classic iframe is reserved for the admin radar.
  const prefix='/api/studio-v1', BASE=prefix, api=(path,body,method=body?'POST':'GET')=>wbApi(prefix+path,{method,body:body?JSON.stringify(body):undefined});
  const input=(label,key,v,max,rows=1)=>`<label>${label}<textarea aria-label="${label}" rows="${rows}" maxlength="${max}" data-field="${key}">${esc(v)}</textarea></label>`;
  const option=(v,k,label)=>`<option value="${k}" ${v===k?'selected':''}>${esc(label)}</option>`;
  const choices=(label,key,v,items)=>`<label>${label}<select data-field="${key}" aria-label="${label}">${Object.entries(items).map(([k,t])=>option(v,k,t)).join('')}</select></label>`;
  const blank=()=>({head:'',body:'',quote:'',kind:'flow',a:'',b:''});
  let work=null, resume=null, rafFilm, watch, homeImg=null, direction='';
  names.film='视频制作';
  function stopFilm(){
    cancelAnimationFrame(rafFilm);clearTimeout(watch);
    if(work)work.playing=false;
  }
  function enter(draft,meta={},images={}){
    stopFilm();
    work={draft,images,i:0,time:2.45,history:[],message:'',ask:'',...meta};
    go('film');
  }
  function returnAfterLogin(fn){
    if(user)return fn();
    resume=fn;openAuth('login');
  }
  async function decode(src){
    const img=new Image();img.src=src;await img.decode();return img;
  }
  async function localImage(f){
    if(!f||!/^image\/(png|jpeg|webp)$/.test(f.type)||f.size>10485760)throw Error('请选择10 MB内的 PNG / JPG / WebP');
    const url=URL.createObjectURL(f);
    try{return await decode(url)}finally{URL.revokeObjectURL(url)}
  }
  async function mediaUrl(path){
    const r=await fetch(BASE+path,{headers:{authorization:'Bearer '+token}});
    if(!r.ok)throw Error('文件读取失败，请检查登录状态');
    const blob=await r.blob();
    if(mediaBlobUrl)URL.revokeObjectURL(mediaBlobUrl);
    mediaBlobUrl=URL.createObjectURL(blob);
    return mediaBlobUrl;
  }
  async function fetchFile(path){
    // A redraw may replace a work's files without increasing its version.
    const r=await fetch(prefix+path,{headers:{Authorization:'Bearer '+token},...(path.startsWith('/works/')?{cache:'no-store'}:{})});
    if(!r.ok)throw Error('文件读取失败，请检查登录状态');
    return r.blob();
  }
  async function storeImages(w){
    for(const key of ['bg','logo','reference']){
      const img=w.images[key];
      if(!img||w.draft[key])continue;
      if(img.savedId){w.draft[key]=img.savedId;continue}
      const c=document.createElement('canvas'),k=Math.min(1,2560/Math.max(img.width,img.height));
      c.width=Math.max(1,Math.round(img.width*k));c.height=Math.max(1,Math.round(img.height*k));
      c.getContext('2d').drawImage(img,0,0,c.width,c.height);
      const data=await new Promise(resolve=>c.toBlob(resolve,'image/png'));
      if(!data)throw Error('图片转换失败');
      w.draft[key]=(await wbApi(prefix+'/images',{method:'POST',headers:{'content-type':'image/png'},body:data})).id;
    }
  }
  async function openGeneration(text,source='',url='',row=null,angle=null){
    const images={bg:homeImg||opts().background,logo:opts().logo,reference:useReference?ref.filter(x=>x.role>=2).at(-1)?.img:null};
    if(text===sample&&mode===0&&!row){
      enter(BitFilm.example(speed),{sample:true,row,ask:direction},images);
      if(direction&&user)await askAgent(false);
      return;
    }
    return startQuick(text,source,url,row,images,angle);
  }
  async function openProject(id){
    const item=realProjects.find(p=>p.id===id);
    if(!item)throw Error('请刷新作品列表');
    if(item.legacy){
      const p=(await wbApi('/api/projects/'+encodeURIComponent(id))).project;
      if(p.ownerId!==user.id)throw Error('旧工程没有可验证的账号归属');
      const clean=v=>String(v||'').replace(/\[\/?[^\]]{1,12}\]/g,'').trim();
      const old=(p.slides||[]).map(s=>clean(s.copy));
      const title=clean([p.headline1,p.headline2,p.headline3].join(''))||p.name;
      const d={...BitFilm.example(old.length===3?9:12),title,brief:[title,...old].join('\n'),source:clean(p.meta)||'旧稿 · 请核对原始出处',url:''};
      d.slides=d.slides.map((_,i)=>{const [head,...rest]=(old[i]||'').split('\n');return {...blank(),head,body:rest.join(''),quote:head}});
      const images={};
      if(p.assets?.master)images.bg=await decode('/api/assets/'+encodeURIComponent(p.assets.master)+'/file');
      enter(d,{legacyId:id,message:'已导入旧稿和可读取底图。旧动画、音乐不迁移，最多取四幕。请核对出处并用导演重排，保存为新版副本。'},images);
      return;
    }
    const state=await api('/works/'+id),images={};
    for(const key of ['bg','logo']){
      if(!state.draft[key])continue;
      const url=URL.createObjectURL(await fetchFile('/images/'+state.draft[key]));
      try{images[key]=await decode(url)}finally{URL.revokeObjectURL(url)}
    }
    if(state.quick||!state.draft.title||!state.draft.slides.every(s=>s.head&&s.body)){
      quick={...state,images};return go('quick');
    }
    enter(state.draft,state,images);
  }
  function filmView(){
    const w=work,d=w.draft,s=d.slides[w.i],busy=w.busy||!!w.job;
    const slider=(key,t,min,max)=>`<label>${t} <output>${d[key]}%</output><input aria-label="${t}" type="range" min="${min}" max="${max}" data-field="${key}" value="${d[key]}"></label>`;
    const tabs=d.slides.map((v,i)=>`<button data-a="fxScene${i}" class="${i===w.i?'chosen':''}">0${i+1}　${esc(v.head.split('\n')[0]||['提问','解释','证据','答案'][i])}</button>`).join('');
    const changes=[];
    if(w.proposal){
      const next=w.proposal;
      for(const k of ['title','cover','deck','top','bottom','tone','shade'])if(next[k]!==d[k])changes.push([''+({title:'标题',cover:'封面',deck:'副题',top:'上边距',bottom:'下边距',tone:'色调',shade:'遮罩'})[k],d[k],next[k]]);
      d.slides.forEach((v,i)=>{for(const k of ['head','body','quote','kind','a','b','punch'])if(v[k]!==next.slides[i][k])changes.push(['第'+(i+1)+'幕 · '+({head:'画面标题',punch:'结论',body:'正文',quote:'依据',kind:'动画',a:'主词',b:'副词'})[k],v[k],next.slides[i][k]])});
    }
    return `<div class="between wrap mb"><h1 style="font-size:26px">${w.id?'编辑作品':w.sample?'手写输入实验':'编排分镜'}</h1>
      <div class="row wrap">${w.coverIssue&&w.delivered===w.version&&w.coverVersion!==w.version?act('补做封面','fxRetryCover','outline'):act('导出封面','fxCover','outline')}${w.delivered?act(w.delivered===w.version&&!w.dirty?'下载 MP4':'下载上次成片','fxMovie','outline'):''}
      <button data-a="fxSave" class="outline" ${busy?'disabled':''}>保存草稿</button>
      <button data-a="fxRender" class="primary" ${busy?'disabled':''}>${w.job?'正在合成':w.delivered?'返修并生成 MP4':'生成真实视频'}</button></div></div>
      <div class="filmgrid"><div>
      <div class="filmstatus" role="status" id="filmStatus">${esc(w.error||w.message||(w.sample?'样片仅预览分镜，提交生成时由 MiniMax 制作封面。':'封面独立生成，可以单独调整。'))}</div>
      <fieldset ${w.busy?'disabled':''} class="studioFields">
      <section class="box director">${w.job?'<small>成片正在合成。可以继续提要求，修改将用于下一版。</small>':''}<div class="between"><b>AI 导演</b><select aria-label="修改范围" id="fxScope">${option(w.single?'one':'all','all','整条视频')}${option(w.single?'one':'all','one','只改第 '+(w.i+1)+' 幕')}</select></div>
      ${w.history.length?'<details '+(w.proposal?'open':'')+'><summary>对话记录</summary>'+w.history.map(a=>'<p><b>'+esc(a.who)+'</b>　'+esc(a.text)+'</p>').join('')+'</details>':''}
      <textarea rows="2" id="fxPrompt" aria-label="导演要求" maxlength="1000" placeholder="例如：第一幕用一个生活里的反常识问题，最后一句回答它；也可直接补充出处、事实和要强调的重点。">${esc(w.ask)}</textarea>
      <div class="between wrap"><small>会将原文、分镜及近几轮对话交给已配置的模型。</small><div>${w.undo?act('撤销上次修改','fxUndo','outline small'):''} ${act('发送要求','fxAsk','dark small')}</div></div>
      ${w.proposal?`<div class="diff">${changes.map(([k,a,b])=>'<p><b>'+k+'</b>　<del>'+esc(a)+'</del> → '+esc(b)+'</p>').join('')}${act('应用修改','fxApply','primary small')}${act('放弃','fxDrop','outline small')}</div>`:''}</section>
      </fieldset><fieldset ${busy?'disabled':''} class="studioFields">
      <section class="box">${input('发布标题','title',d.title,42)}<details><summary>封面文字</summary>${input('封面标题','cover',d.cover||d.slides[0].head,24,2)}${input('画面构思参考（不印在封面）','deck',d.deck||'',24)}</details>
      <div class="filmTabs">${tabs}</div>
      ${input('画面标题','head',s.head,24,2)}
      ${input('一句话结论','punch',s.punch||'',16)}${input('正文 · 本幕新增的信息','body',s.body,170,3)}
      <div class="filmInputs">${choices('代码动画','kind',s.kind,BitFilm.kinds)}${input('主词 / 数值','a',s.a,10)}${input('副词 / 单位','b',s.b,10)}</div>
      ${input('本幕依据 · 从原文摘录','quote',s.quote,180,2)}
      <details ${!d.title?'open':''}><summary>原文与出处</summary>${input('原文','brief',d.brief,8000,5)}${input('片上来源','source',d.source,36)}${input('原始链接 / DOI','url',d.url,512)}</details></section>
      </fieldset></div>
      <aside class="filmAside"><div class="previewPaper"><canvas width="1080" height="1920" id="fxCanvas"></canvas>
      <div class="row">${act('播放','fxPlay','small')}<input aria-label="时间轴" id="fxSeek" type="range" step=".01" min="0" max="${d.slides.length*3-.01}" value="${w.time}"><small>${d.slides.length*3}s</small>${act('存图','fxStill','small')}</div></div>
      <fieldset class="studioFields box" ${busy?'disabled':''}><div class="between"><b>全片底板</b>${act(w.images.bg?'换底图':'上传底图','fxPick','outline small')}${w.images.bg?act('移除','fxClear','small'):''}</div>
      <input type="file" hidden id="fxFile" accept="image/png,image/jpeg,image/webp">
      <small>建议 1080 × 1920，带刊头或页脚时调整留白。</small>
      <div class="filmInputs">${choices('版面','tone',d.tone,{paper:'纸白',night:'墨绿'})}${w.images.bg?choices('缩放','fit',d.fit,{cover:'铺满裁切',contain:'完整显示'}):''}
      ${choices('转场音','sound',String(!!d.sound),{true:'轻音',false:'静音'})}</div>
      ${w.images.bg?slider('top','上留白',6,20)+slider('bottom','下留白',7,22)+slider('shade','阅读遮罩',0,100):''}</fieldset></aside></div>`;
  }
  function frame(){
    const w=work,c=wb$('fxCanvas');if(!c||!w)return;
    try{BitFilm.draw(c,w.draft,w.time,w.images.bg,w.images.logo);w.layoutError=''}
    catch(e){w.layoutError=e.message;wb$('filmStatus').textContent=e.message}
    wb$('fxSeek').value=w.time;
  }
  function refreshFilm(){
    stopFilm();if(page!=='film'||!work)return;
    wb$('page').innerHTML=filmView();frame();
    if(work.job)pollFilm(work);
  }
  function seekFilm(t){
    const w=work;w.time=t;w.i=Math.floor(t/3);frame();
  }
  function playFilm(){
    const w=work;
    if(w.playing){refreshFilm();return}
    const end=w.draft.slides.length*3;
    document.querySelectorAll(".studioFields").forEach(el=>el.disabled=true);w.playing=true;wb$('fxPlay').textContent='暂停';
    const start=performance.now()-(w.time>end-.05?0:Math.floor(w.time/3)*3000);
    function tick(){
      if(!w.playing||work!==w)return;
      const time=(performance.now()-start)/1000;
      seekFilm(Math.min(time,end-.01));
      if(time>=end){refreshFilm();return}
      rafFilm=requestAnimationFrame(tick);
    }
    tick();
  }
  function pollFilm(w){
    watch=setTimeout(async()=>{
      if(w!==work||page!=='film')return;
      try{
        const st=await api('/works/'+w.id+'/status');
        if(w!==work||page!=='film')return;
        if(st.version!==w.version)throw Error('已有其他修改');
        Object.assign(w,st);w.message=st.job?'正在合成 '+st.job.progress+'% · 可离开，稍后在我的作品查看':st.delivered===st.version?'已完成，可下载 MP4。'+(st.coverIssue?'封面未完成，'+st.coverIssue:''):'任务中断，请重试';
        if(w.job){
          wb$('filmStatus').textContent=w.message;
          pollFilm(w);return;
        }
        if(!w.job){
          if(w.row){w.row.status=st.delivered===st.version?'已完成':'失败';w.row.note=w.message}
          await Promise.all([loadProjects(),loadAccess()]);renderTop();
        }
        refreshFilm();
      }catch(e){w.message=e.message+'，请从我的作品重新打开';w.job=null;refreshFilm()}
    },1200);
  }
  function changed(w){
    w.dirty=true;w.proposal=null;w.error='';w.message='有未保存的修改';
  }
  async function askAgent(initial=false){
    const w=work;if(!w||w.busy)return;
    const request=(initial?'依据原文生成完整分镜。':'')+w.ask.trim();
    if(!request)return toast('请写下要求');
    w.proposal=null;w.error='';w.message='导演正在读原文、检查分镜…';w.busy=true;refreshFilm();
    try{
      const r=await api('/direct',{draft:w.draft,history:w.history,request,initial,scope:!initial&&w.single?w.i+1:0});
      w.history=[...w.history,{who:'我',text:request},{who:'导演',text:r.reply}].slice(-12);
      w.ask='';w.message=r.reply;w.dirty=true;
      if(initial&&r.proposal){w.draft=r.proposal;w.message+=' 请核对分镜与出处。'}
      else w.proposal=r.proposal||null;
    }catch(e){w.message=e.message+'。原稿保留，可手动编辑或重新发送。'}
    finally{w.busy=false;if(w===work)refreshFilm()}
  }
  async function saveFilm(render){
    const w=work;if(w.busy||w.job)return;
    if(w.proposal)return toast('请先应用或放弃导演的修改');
    if(render&&w.layoutError)return toast(w.layoutError);
    w.busy=true;w.error='';w.message='正在保存作品和底图…';refreshFilm();
    try{
      await storeImages(w);
      const route='/works'+(w.id?'/'+w.id:'');
      const info=await api(route,{draft:w.draft,history:w.history,legacyId:w.legacyId,version:w.version},w.id?'PUT':'POST');
      Object.assign(w,info);w.dirty=false;w.message='已保存到我的作品';
      await loadProjects();
      if(render){
        const state=await api('/works/'+w.id+'/render',{version:w.version});
        Object.assign(w,state);w.message='正在合成，可离开页面，稍后在我的作品查看';
      }
    }catch(e){w.message=e.message;if(e.status===402)await openPayment()}
    finally{w.busy=false;if(w===work)refreshFilm()}
  }
  document.addEventListener('click',async e=>{
    const k=e.target.closest('[data-a]')?.dataset.a;if(!k||!k.startsWith('fx'))return;
    e.stopImmediatePropagation();e.preventDefault();
    const w=work;
    try{
      if(k==='fxHome')return wb$('fxHomeFile').click();
      if(k==='fxHomeClear'){homeImg=null;return go('home')}
      if(k==='fxPlay')return playFilm();
      if(k==='fxPick')return wb$('fxFile').click();
      if(k==='fxRetryCover'&&w&&!w.job&&!w.busy){
        if(w.dirty)return toast('请先保存修改并生成当前版本');
        w.busy=true;
        try{
          const next=await api('/works/'+w.id+'/reprint',{version:w.version,coverRevision:w.coverRevision||0});
          Object.assign(w,next,{message:'正在补做封面'});
        }finally{w.busy=false;if(work===w)refreshFilm()}
        return;
      }
      if(k==='fxCover'){
        if(!w.id||w.dirty)return toast('请先保存并生成当前版本，再下载封面');
        const state=await api('/works/'+w.id+'/status');
        if(state.coverVersion!==w.version||state.version!==w.version)return toast(state.coverIssue||'当前版本还没有生成封面');
        return save(await fetchFile('/works/'+w.id+'/cover'),'孢子AI-cover.png');
      }
      if(k==='fxStill')return wb$('fxCanvas').toBlob(b=>save(b,'孢子AI-'+(w.i+1)+'.png'));
      if(k==='fxMovie')return save(await fetchFile('/works/'+w.id+'/movie'),'孢子AI.mp4');
      if(k==='fxAsk')return returnAfterLogin(()=>askAgent(!w.draft.title&&!w.single));
      if(k==='fxSave'||k==='fxRender')return returnAfterLogin(()=>saveFilm(k==='fxRender'));
      if(k.startsWith('fxScene'))seekFilm(Number(k.slice(7))*3+2.45);
      if(k==='fxClear'){w.undo=null;delete w.images.bg;delete w.draft.bg;w.draft.aiPlate=false;Object.assign(w.draft,{top:13,bottom:16});changed(w)}
      if(w.job&&['fxApply','fxUndo'].includes(k))return toast('正在生成当前版本，完成后即可应用修改');
      if(k==='fxApply'&&w.proposal){w.undo=w.draft;w.draft=w.proposal;changed(w)}
      if(k==='fxDrop'){w.proposal=null;w.message='已保留原稿'}
      if(k==='fxUndo'&&w.undo){w.draft=w.undo;w.undo=null;changed(w)}
      refreshFilm();
    }catch(err){toast(err.message)}
  },true);
  document.addEventListener('input',e=>{
    const w=work,x=e.target;
    if(x.id==='useReference'){useReference=x.checked;return}
    if(x.id==='aiPlate'){aiPlate=x.checked;return}
    if(x.id==='artDirection'){artDirection=x.value;return}
    if(x.id==='fastWeb'){online=x.checked;return}
    if(x.id==='fxDirection'){direction=x.value;return}
    if(!w||page!=='film')return;
    if(x.id==='fxSeek'){stopFilm();seekFilm(+x.value);return}
    if(x.id==='fxPrompt'){w.ask=x.value;return}
    if(x.id==='fxScope'){w.single=x.value==='one';return}
    const k=x.dataset.field;if(!k)return;
    if(w.playing){stopFilm();wb$('fxPlay').textContent='播放'}
    const dest=['head','body','a','b','kind','quote','punch'].includes(k)?w.draft.slides[w.i]:w.draft;
    dest[k]=x.type==='range'?+x.value:k==='sound'?x.value==='true':x.value;
    if(x.type==='range')x.parentElement.querySelector('output').textContent=x.value+'%';
    if(k==='head')document.querySelector('.filmTabs .chosen').textContent='0'+(w.i+1)+'　'+x.value.split('\n')[0];
    w.undo=null;document.querySelector('[data-a=fxUndo]')?.remove();changed(w);wb$('filmStatus').textContent=w.message;document.querySelector('.diff')?.remove();frame();
  });
  document.addEventListener('change',async e=>{
    const x=e.target;
    if(x.dataset.frefrole!=null){const q=quick,i=+x.dataset.frefrole;if(q?.revRefs?.[i])q.revRefs[i].role=+x.value;return}
    if(x.id==='fastRefFile'){
      const files=[...(x.files||[])];x.value='';
      const q=quick;if(!q||!files.length)return;
      for(const f of files){
        if(!/^image\/(png|jpeg|webp)$/.test(f.type)||f.size>10485760){toast('请选择 10 MB 内的 PNG / JPG / WebP');continue}
        try{const img=await localImage(f),url=URL.createObjectURL(f);(q.revRefs||(q.revRefs=[])).push({img,url,name:f.name,role:3})}catch{toast('图片无法解码')}
      }
      if(visible(q))showQuick();
      return;
    }
    if(x.dataset.ref!=null){useReference=false;if(+x.value===1&&homeImg)homeImg=null;go("assets");return}
    if(x.id==='fxSeek')return refreshFilm();
    if(!['fxFile','fxHomeFile'].includes(x.id)||!x.files[0])return;
    try{
      const img=await localImage(x.files[0]);
      if(x.id==='fxHomeFile'){homeImg=img;go('home');return}
      work.images.bg=img;delete work.draft.bg;work.undo=null;changed(work);refreshFilm();
    }catch(err){toast(err.message)}
  });
  const style=document.createElement('style');
  style.textContent=`.filmgrid{display:grid;grid-template-columns:minmax(0,1fr) minmax(310px,36%);gap:24px;align-items:start}.studioFields{border:0;padding:0;margin:0;min-width:0}.filmgrid .box{padding:17px;margin:0 0 14px}.filmgrid label{display:block;font-size:13px;color:#58605d;margin:9px 0}.filmgrid textarea,.filmgrid select{font-size:15px;color:#152b25;padding:9px;border:1px solid #d9e0da;border-radius:9px;background:#fcfdfa;display:block;width:100%;margin-top:4px;resize:vertical}.filmgrid textarea{min-height:0}.filmgrid input[type=range]{width:100%;accent-color:#136452;min-width:0}.filmgrid #fxScope{width:auto}.filmgrid .director{background:#f2f8f3}.filmInputs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.filmTabs{display:flex;gap:5px;margin:16px 0}.filmTabs button{flex:1;background:#f5f5f1;text-align:left;font-size:13px;padding:10px 8px;overflow-wrap:anywhere}.filmTabs .chosen{background:#174e43;color:white}.filmstatus{font-size:14px;padding:10px 0;color:#195b49;white-space:pre-line}.previewPaper{background:#e0e6de;padding:12px;border-radius:16px;margin-bottom:12px}.filmAside{position:sticky;top:10px;min-width:0}.filmgrid canvas{width:min(100%,31vh);height:auto;display:block;aspect-ratio:9/16;margin:auto;border-radius:5px;box-shadow:0 2px 10px #10271916}.filmgrid summary{cursor:pointer;font-size:14px;margin:10px 0}.filmgrid p{white-space:pre-wrap;overflow-wrap:anywhere}.diff{font-size:14px}.diff del{color:#927f78}.filmgrid small{font-size:12px}.filmgrid .row button{white-space:nowrap}.studioFields[disabled]{opacity:.7}@media(max-width:920px){.filmgrid{display:flex;flex-direction:column-reverse}.filmgrid>*,.filmAside{width:100%;position:static}.filmgrid .box{padding:10px}.filmTabs{flex-wrap:wrap}.filmTabs button{min-width:41%}}`;
  document.head.appendChild(style);

  // Prompt → durable work → result. The form editor is an explicit secondary action.
  let quick=null, quickTimer, movieUrl='', mediaBlobUrl='', online=true, useReference=false, aiPlate=false, artDirection='';
  const artOptions=()=>({aiPlate,artDirection,referenceRole:ref.filter(x=>x.role>=2).at(-1)?.role===2?'person':'style'});
  const outputs=['video','carousel','cover'],labels=['生成视频','生成图文','生成封面'];
  function searchControl(){
    return `<div class="lookup"><label><input id="fastWeb" type="checkbox" ${online?'checked':''}> 联网找资料</label><small>从选题前 240 字提取关键词并发送到外部搜索服务，私密原文请关闭。</small></div>`;
  }
  names.quick='作品预览';
  const randomId=()=>Array.from(crypto.getRandomValues(new Uint8Array(12)),v=>v.toString(16).padStart(2,'0')).join('');
  let detachPlayback=null;
  function releaseQuick(){
    if(detachPlayback){detachPlayback();detachPlayback=null}
    clearTimeout(quickTimer);
    if(movieUrl)URL.revokeObjectURL(movieUrl);
    if(mediaBlobUrl)URL.revokeObjectURL(mediaBlobUrl);
    movieUrl='';mediaBlobUrl='';
  }
  function workMedia(q,file,preview=false){
    const v=file==='movie'?(q.delivered||q.version):(q.coverVersion||q.version);
    return prefix+'/works/'+q.id+'/'+file+'?token='+encodeURIComponent(token)+(preview?'&preview=1':'')+'&v='+v+'&r='+(q.coverRevision||0);
  }
  function visible(q){return page==='quick'&&quick===q}
  async function queueQuick(q){
    if(q.sending)return;
    q.sending=true;q.error='';q.job={phase:'upload'};
    if(visible(q))showQuick();
    try{
      await storeImages(q);
      if(!visible(q))return;
      const result=await api('/quick',{draft:q.draft,requestId:q.key});
      Object.assign(q,result);
      if(q.id)setHash('work/'+q.id);
      if(!q.job&&q.id&&visible(q))await latest(q);
      await loadProjects();
    }catch(e){
      q.job=null;q.error=e.message;
      if(e.status===402&&visible(q))await openPayment();
    }finally{q.sending=false;if(visible(q))showQuick()}
  }
  function startQuick(text,source,url,row,images,angle=null){
    const draft={brief:text,source,url,direction:angle?angleDirection(angle):direction,output:row||source?'video':outputs[mode],web:online,...artOptions(),slides:Array.from({length:speed/3},blank)};
    const q={draft,prompt:text,images,row,key:randomId(),job:{phase:'upload'},...(angle?{angleName:angle.name}:{})};
    quick=q;go('quick');return queueQuick(q);
  }
  async function latest(q){
    const state=await api('/works/'+q.id);
    if(!visible(q))return;
    Object.assign(q,state);
    if(!q.job&&q.draft.bg&&!q.images.bg){
      try{q.images.bg=await localImage(await fetchFile('/images/'+q.draft.bg))}
      catch{q.message='无法读取底图预览，请从我的作品重新打开。'}
      if(!visible(q))return;
    }
    if(!q.job){
      if(q.row){q.row.id=q.id;q.row.status=q.error?'失败':'已完成';q.row.note=q.error||'已在我的作品保存'}
      await Promise.all([loadProjects(),loadAccess()]);
      if(!visible(q))return;
      renderTop();
    }
    showQuick();
  }
  function followQuick(q){
    clearTimeout(quickTimer);
    quickTimer=setTimeout(async()=>{
      if(!visible(q))return;
      try{
        const st=await api('/works/'+q.id+'/status');
        if(!visible(q))return;
        if(!st.job||st.planned&&!q.draft.title)return await latest(q);
        Object.assign(q,st);showQuick();
      }catch{
        if(!visible(q))return;
        q.network=true;q.error='暂时无法读取进度，已提交的任务会继续处理。';q.job=null;showQuick();
      }
    },1350);
  }
  // Store only: MP4 and PNG are already compressed. UTF-8 filenames, small files, classic ZIP.
  // CRC runs in chunks with a yield so a slow machine keeps responding while a pack is built.
  async function packFiles(entries,onProgress){
    const utf=new TextEncoder(),local=[],directory=[];
    const table=Uint32Array.from({length:256},(_,x)=>{for(let j=0;j<8;j++)x=(x>>>1)^(x&1?0xedb88320:0);return x});
    const le=(...words)=>new Uint8Array(words.flatMap(([n,size])=>Array.from({length:size},(_,i)=>(n>>>(8*i))&255)));
    let offset=0,total=0;
    for(const [i,[name,data]] of entries.entries()){
      const file=utf.encode(name),bytes=typeof data==='string'?utf.encode(data):new Uint8Array(data);
      let crc=0xffffffff;
      for(let p=0;p<bytes.length;p++){
        crc=table[(crc^bytes[p])&255]^(crc>>>8);
        if((p&0x1ffff)===0x1ffff){onProgress?.(i,name);await new Promise(r=>setTimeout(r,0))}
      }
      const fields=le([20,2],[2048,2],[0,2],[0,2],[33,2],[~crc,4],[bytes.length,4],[bytes.length,4],[file.length,2],[0,2]);
      local.push(le([0x04034b50,4]),fields,file,bytes);
      directory.push(le([0x02014b50,4],[20,2]),fields,le([0,2],[0,2],[0,2],[0,4],[offset,4]),file);
      offset+=30+file.length+bytes.length;total+=46+file.length;
      onProgress?.(i+1,name);await new Promise(r=>setTimeout(r,0));
    }
    return new Blob([...local,...directory,le([0x06054b50,4],[0,4],[entries.length,2],[entries.length,2],[total,4],[offset,4],[0,2])],{type:'application/zip'});
  }
  async function downloadSet(q,onProgress){
    const d=q.draft,entries=[],path='/works/'+q.id+'/';
    const add=async(name,route)=>{onProgress?.('读取 '+name);entries.push([name,await (await fetchFile(path+route)).arrayBuffer()])};
    if(q.output==='video'||!q.output)await add('video.mp4','movie');
    if(q.coverVersion===q.version)await add('cover.png','cover');
    else entries.push(['封面待生成.txt',q.coverIssue||'请在作品页单独生成封面。']);
    if(q.output==='carousel')for(let i=1;i<=d.slides.length;i++)await add('page-'+i+'.png','page'+i);
    entries.push(['文案.txt',[d.title,...(d.alternatives||[]),...d.slides.map(s=>[s.head.replace(/\n/g,''),s.body].join('\n'))].join('\n\n')]);
    entries.push(['出处.txt',d.slides.map((s,i)=>{
      const r=(d.references||[]).find(x=>x.id===s.refId&&x.text.includes(s.quote));
      return ['第 '+(i+1)+' 幕',r?.type||'手动材料',r?.name||s.credit||d.source,s.quote,r?.url||(!s.refId?d.url:'')].join('\n');
    }).join('\n\n')]);
    if(q.output==='video'||!q.output){
      const miniSrt=d.style==='mini';
      const at=t=>{const ms=Math.round(t*1000),p=(n,l=2)=>String(n).padStart(l,'0');return p(Math.floor(ms/3600000))+':'+p(Math.floor(ms/60000)%60)+':'+p(Math.floor(ms/1000)%60)+','+p(ms%1000,3)};
      entries.push(['要点.srt',d.slides.map((s,i)=>{const a=miniSrt?i*3:1.2+i*3.4,b=miniSrt?a+3:1.2+(i+1)*3.4;return [i+1,at(a)+' --> '+at(b),s.punch||s.head].join('\n')}).join('\n\n')+'\n']);
    }
    onProgress?.('压缩');
    const blob=await packFiles(entries,(i,name)=>onProgress?.('压缩 '+Math.min(entries.length,i+1)+'/'+entries.length+' '+name));
    save(blob,'孢子AI-v'+q.version+'.zip');
  }
  function resultSources(d){
    const p=d.provenance||{},found=p.found||[],refs=d.references||[];
    function link(x){
      let url='';try{const u=new URL(x.url);if(u.protocol==='https:')url=u.href}catch{}
      return (url?'<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(x.name)+' ↗</a>':esc(x.name))+' · '+esc(x.type);
    }
    return '<details><summary>分镜与出处　'+d.slides.length+' 幕</summary>'+d.slides.map((v,i)=>{
      const r=refs.find(x=>x.id===v.refId&&x.text.includes(v.quote));
      return '<p><b>0'+(i+1)+'　'+esc(v.head.replace(/\n/g,''))+'</b><br>'+esc(v.body)+'<br><small>'+(r?link(r):'手动材料')+'<br>'+esc(v.quote)+'</small></p>';
    }).join('')+'</details>'+
    (found.length?'<details><summary>检索记录 · 摘要仅供核对</summary>'+found.map(r=>'<p>'+link(r)+' · '+esc(r.provider)+'<br>'+esc(r.text)+'</p>').join('')+'</details>':'');
  }
  function reportView(q){
    const p=q.draft.provenance||{},found=p.found||[];
    const count=new Set((q.draft.references||[]).filter(r=>r.provider&&q.draft.slides.some(s=>s.refId===r.id&&r.text.includes(s.quote))).map(r=>r.url)).size;
    const msg=p.web==='ok'?'搜到 '+found.length+' 条资料，引用 '+count+' 条'+(count?'':' · 本稿未引用网络结果'):p.web==='empty'?'未搜到相关摘要，未引入新资料':p.web==='unavailable'?'检索服务未连通，本稿未使用联网资料':p.web==='off'?'仅用已有材料':'';
    const codes={OK:'完成',NOT_CONFIGURED:'未配置',TIMEOUT:'超时',EMPTY:'无结果',NETWORK:'连接失败',FORMAT:'返回格式异常',MODEL_CONFIG:'文本模型未配置',DRAFT_RETAINED:'终审未通过，保留初稿',REJECTED:'校验退回',INVALID_STORY:'分镜不合格',EMPTY_RESPONSE:'模型无返回',DIRECT:'模型直写',TEMPLATE:'模板画面',FALLBACK:'回退模板',LAYOUT:'版面告警',LEGACY:'改用旧渲染',NO_BROWSER:'缺少浏览器'};
    const limit=(p.events||[]).some(x=>x.code==='NOT_CONFIGURED')?' · 未配置全网搜索，仅查公开索引和已接入原站':'';
    return '<div class="reportLine">'+esc(msg+limit)+'</div><details><summary>制作记录 · '+esc((q.id||'').slice(-8))+'</summary><small>'+esc(q.id)+' / v'+esc(q.version)+'</small>'+
      (p.events||[]).map(e=>'<p>'+esc(e.provider)+' · '+esc(codes[e.code]||e.code)+' · '+esc(e.count)+' 条</p>').join('')+
      (q.events||[]).filter(e=>e.stage!=='search').map(e=>'<div>'+esc(({queued:'入队',keywords:'拆题',sources:'实际采用',research:'资料',draft:'初稿',review:'终审',compose:'画面',cover:'封面',plate:'底图',pages:'图文页',video:'成片'})[e.stage]||e.stage)+'　'+esc([codes[e.code]||e.code,e.model,e.op,e.detail].filter(Boolean).join(' · '))+'　'+(e.elapsed/1000).toFixed(1)+' s</div>').join('')+'</details>';
  }
  function breedBoxHtml(q){
    if(!q.breedBox)return '';
    return `<div class="box breedBox"><div class="between wrap"><b>继续繁衍 · 以这条为母本</b><button type="button" class="small outline" data-a="fastBreedClose">收起</button></div>
        <p class="muted">围绕这条作品的主题和优势，拆出新的解读角度各出一条视频。</p>
        <div class="row wrap"><label class="batchCount">繁衍数量 <select id="breedCount">${countOptions(q.breedCount||2)}</select></label>
        <button type="button" class="dark" data-a="fastBreedGo" ${q.busy?'disabled':''}>按角度拆解并生成</button></div>
        ${q.breedResult?`<div class="breedResult">${q.breedResult.map((r,i)=>`<div class="item"><small>${String(i+1).padStart(2,'0')}</small><div class="fill"><b>${esc(r.name||'')}</b>${r.error?`<br><small>${esc(r.error)}</small>`:''}</div><span class="pill">${r.error?'失败':'已排队'}</span>${r.id?`<button type="button" class="outline small" data-a="wbopenproj:${esc(r.id)}">查看</button>`:''}</div>`).join('')}</div>`:''}</div>`;
  }
  function showQuick(){
    const q=quick;if(!q||!visible(q))return;
    releaseQuick();q.pageIndex=0;
    const d=q.draft,phase=q.job?.phase,output=q.output||d.output||'video',video=output==='video',carousel=output==='carousel';
    const ready=!!(video?q.delivered:q.printVersion)&&(video?q.delivered:q.printVersion)===q.version&&!q.job;
    const ok=!!d?.title&&d.slides.every(s=>s.head&&s.body);
    const title=ok?d.title:q.prompt||d?.brief||'未完成的选题';
    const fail=!ready&&!q.job, hasCover=!!q.coverVersion&&q.coverVersion===q.version;
    const steps=[d.web?'检索资料':'整理材料','撰稿','审稿','封面',...(video?['成片']:[])];
    const step={queued:0,upload:0,research:0,writing:1,review:2,cover:3,rendering:4}[phase]??0;
    const heading=ready?(video?'视频':carousel?'图文':'封面')+((video||carousel)&&hasCover?'与封面':'')+'已生成':fail?(q.network?'正在等待连接':'还差一步'):phase==='queued'?'已排队':phase==='upload'?'保存素材':('正在'+steps[step]);
    const pages=carousel?d.slides.map((v,i)=>act('第 '+(i+1)+' 页','fastPage'+(i+1),'outline small')).join(''):'';
    const actions=ready?`<div class="row wrap">${video?act('下载视频','fastDownload','primary','down'):''}${hasCover?act('保存封面','fastCover',video?'outline':'primary'):''}${act('打包下载','fastSet','outline')}${act('复制文案','fastCopy','outline')}${video?act('精修','fastEdit','outline'):''}${video?act('继续繁衍','fastBreed','outline'):''}</div>
      <div id="breedSlot">${breedBoxHtml(q)}</div>
      ${pages?'<div class="row wrap">'+pages+act('保存当前页','fastSavePage','dark small')+'</div>':''}
      ${q.plateIssue?'<p role="alert">底图未生成，已沿用默认版面。'+esc(q.plateIssue)+'</p>':''}
      <div class="coverCard">${hasCover?'<button data-a="fastPreview" aria-label="放大封面"><img id="coverThumb" alt="独立封面"></button>':''}
        <div class="fill"><b>${hasCover?'封面 · 1080 × 1920':'封面待生成'}</b><br>
        <small>${hasCover?(q.coverMode==='MINIMAX'?esc(q.coverModel)+' · 发布前请核对图中文字':'旧版封面，可用 MiniMax 重绘'):''}</small>
        ${q.coverIssue?'<p role="alert">'+(hasCover?'重绘未完成，已保留原图。':'')+esc(q.coverIssue)+'</p>':''}
        ${hasCover?act('切换预览','fastPreview','small'):''}${act(hasCover?'重新生成封面':'补做封面','fastVariant','small')}</div></div>
      ${d.alternatives?.length?'<details><summary>更多发布标题</summary>'+d.alternatives.map((t,i)=>'<p>'+esc(t)+act('复制','fastTitle'+i,'small')+'</p>').join('')+'</details>':''}
      <div class="reply"><b>告诉 AI 导演想改什么</b><textarea id="fastText" maxlength="1100" placeholder="直接说要改的内容：封面标题改成「新标题」、封面换成科技感；第二幕正文改得更生活化；第三幕代码动画改成对照图；也可补充出处、事实和要强调的重点。">${esc(q.note||'')}</textarea>
        <div class="revRefs">
          <div class="row wrap"><button type="button" class="outline small" data-a="fastRefPick">${icon('up')}添加参考物</button>${(q.revRefs||[]).length?`<button type="button" class="small outline" data-a="fastRefClear">清空</button>`:''}<small>可上传参考图、Logo 或底图，一并应用</small></div>
          ${(q.revRefs||[]).map((r,i)=>`<div class="revRefItem"><img alt="" src="${r.url}"><select data-frefrole="${i}" aria-label="参考物用途">${[['3','参考图（风格）'],['2','人物参考'],['0','Logo'],['1','底图']].map(([v,l])=>`<option value="${v}" ${+r.role===+v?'selected':''}>${l}</option>`).join('')}</select><button type="button" class="small outline" data-a="fastRefDel:${i}">移除</button></div>`).join('')}
          <input type="file" id="fastRefFile" accept="image/png,image/jpeg,image/webp" multiple hidden>
        </div>
        <div class="between wrap"><small>封面标题 / 画风 / 内容文案 / 代码动画，一句话说清即可</small><button data-a="fastRevise" class="dark" ${q.busy?'disabled':''}>${q.busy?'正在修改…':'修改并生成'}</button></div>
        ${(q.history||[]).length?`<details class="revHistory"><summary>对话与修改记录（${q.history.length}）</summary>${q.history.slice(-8).map((h,i)=>`<p><b>${esc(h.who)}</b>　${esc(h.text)}</p>`).join('')}</details>`:''}</div>
      <div id="fastMsg" role="status">${esc(q.message||'')}</div>
      ${d.provenance?.mode==='editorial'?'<small>模型未交付完整脚本，本条采用已审校的专题素材。</small>':''}
      ${d.provenance?.mode==='extract'?'<small>模型未交付完整脚本，本条使用原文摘编。</small>':''}
      ${resultSources(d)}`:
      fail?`<p role="alert">${esc(q.error||'任务中断，已保留选题。')}</p>
        <div class="row wrap">${!q.network&&output==='cover'&&q.planned&&ok?act('重试封面','fastVariant','primary'):act(q.network?'重新连接':ok?'重试合成':'重新生成','fastRetry','primary')}${act('修改要求','fastBack','outline')}${ok&&video?act('精修','fastEdit','outline'):''}${q.delivered?act('下载上版视频','fastDownload','outline'):''}${hasCover?act('保存封面','fastCover','outline'):''}</div>`:
      `<div class="timeline">${steps.map((v,i)=>'<span class="'+(step>=i?'running':'')+'">'+v+'</span>').join('')}</div>
       <p class="muted">${q.id?'已保存，可以离开。稍后从「我的作品」查看。':'正在提交，请稍候。'}</p>
       ${ok?resultSources(d):''}`;
    wb$('page').innerHTML=`<section class="fastStage">
      <div class="screen">${ok&&(hasCover||output!=='cover')?'<canvas id="fastPoster" width="1080" height="1920"></canvas>':'<div class="fastPulse"><i></i><i></i><i></i><i></i><i></i></div>'}
        ${ready&&video?'<video id="fastPlayer" aria-label="成片预览" playsinline muted controls loop preload="auto"></video><i class="videoSpin" id="videoSpin"></i><span class="videoMsg" id="videoMsg">正在加载成片…</span>':''}
        ${!ok?'<span>孢子AI</span>':!hasCover&&output==='cover'?'<span>等待封面</span>':!hasCover&&!(ready&&video)?'<span>分镜预览</span>':''}</div>
      <article><div class="eyebrow" role="status">${heading}${phase==='rendering'?'　'+Math.min(99,q.job.progress||0)+'%':''}</div>
      <h1>${esc(title.slice(0,84))}${title.length>84?'…':''}</h1>
      <small>${video?videoSeconds(d)+' 秒　·　': ''}${output==='cover'?'独立 PNG':d.slides.length+(video?' 幕':' 页')}　·　竖屏 9∶16</small>${actions}
      ${!q.job&&q.id?reportView(q)+(user?.role==='admin'?act('定位制作日志','fastLog','small'):'')+(q.quick?act('重新联网并改写','fastResearch','outline small'):''):''}</article></section>`;
    const canvas=wb$('fastPoster');
    if(canvas){
      q.coverImg=null;
      const showVideo=ready&&video;
      if(output!=='cover'&&!showVideo){
        try{
          if(!q._off||q._bitmapFor!==d||q._bitmapBg!==q.images.bg||q._bitmapLogo!==q.images.logo){
            const off=q._off||(q._off=document.createElement('canvas'));off.width=1080;off.height=1920;
            BitFilm.draw(off,d,2.55,q.images.bg,q.images.logo);
            q._bitmapFor=d;q._bitmapBg=q.images.bg;q._bitmapLogo=q.images.logo;
          }
          canvas.getContext('2d').drawImage(q._off,0,0);
        }catch{toast('分镜预览暂时不可用')}
      }
      const thumbnail=wb$('coverThumb');
      if(ready&&hasCover){
        const base=workMedia(q,'cover');
        if(thumbnail)thumbnail.src=base+'&thumb=1';
        if(showVideo){
          const player=wb$('fastPlayer');if(player)player.poster=base+'&thumb=1';
        }else{
          new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=reject;im.src=base}).then(img=>{
            if(!canvas.isConnected)return;
            q.coverImg=img;
            if(!q.pageIndex)canvas.getContext('2d').drawImage(img,0,0);
          }).catch(()=>{if(thumbnail)thumbnail.remove();toast('封面载入失败，请重试下载')});
        }
      }
    }
    if(ready&&video){
      const player=wb$('fastPlayer'),spin=wb$('videoSpin'),vmsg=wb$('videoMsg');
      let timer,delayed,usingFull=false,started=false,disposed=false;
      const active=()=>!disposed&&visible(q)&&player.isConnected;
      const stop=()=>{clearTimeout(timer);clearTimeout(delayed);timer=delayed=undefined};
      detachPlayback=()=>{disposed=true;stop()};
      const hide=()=>{stop();spin.remove();vmsg.remove()};
      const show=label=>{
        if(!active()||player.hidden)return;
        vmsg.textContent=label;
        if(!vmsg.isConnected)player.parentElement.append(spin,vmsg);
      };
      const giveUp=()=>{
        if(!active())return;
        hide();disposed=true;player.pause();player.removeAttribute('src');player.load();player.remove();
        const msg=wb$('fastMsg');
        if(msg)msg.textContent='成片加载超时或无法播放，请刷新重试或下载 MP4 查看。';
        toast('成片暂时无法播放，请刷新重试或下载 MP4 查看。');
        drawCoverOnCanvas(q);
      };
      const retry=()=>{
        if(!active()||player.hidden)return;
        if(usingFull||started)return giveUp();
        stop();usingFull=true;
        show('网络较慢，正在重新加载成片…');
        timer=setTimeout(giveUp,12000);
        player.src=workMedia(q,'movie');player.load();
      };
      player.onerror=retry;
      player.onloadedmetadata=()=>{
        if(active()&&!player.hidden){player.muted=true;player.play().catch(()=>{})}
      };
      player.addEventListener('loadeddata',()=>{if(active()&&!started)hide()},{once:true});
      player.addEventListener('playing',()=>{started=true;hide()});
      player.addEventListener('canplay',hide);
      player.addEventListener('pause',hide);
      player.addEventListener('waiting',()=>{
        if(!active()||!started||player.paused||player.hidden||timer)return;
        delayed=setTimeout(()=>show('网络缓冲中…'),250);
        timer=setTimeout(giveUp,24000);
      });
      timer=setTimeout(retry,12000);
      player.src=workMedia(q,'movie',true);player.load();
    }else if(q.job&&q.id&&!q.sending)followQuick(q);
  }
  function drawCoverOnCanvas(q){
    const canvas=wb$('fastPoster');if(!q||!canvas||!q.id||quick!==q)return;
    if(q.coverImg){canvas.getContext('2d').drawImage(q.coverImg,0,0);return}
    const base=workMedia(q,'cover');
    const thumb=new Image();
    thumb.onload=()=>{if(quick!==q)return;const c=wb$('fastPoster');if(c&&!q.coverImg)c.getContext('2d').drawImage(thumb,0,0)};
    thumb.src=base+'&thumb=1';
    const full=new Image();
    full.onload=()=>{if(quick!==q)return;q.coverImg=full;const c=wb$('fastPoster');if(c)c.getContext('2d').drawImage(full,0,0)};
    full.onerror=()=>toast('封面载入失败，请重试下载');
    full.src=base;
  }
  async function reviseQuick(q){
    const request=wb$('fastText')?.value.trim()||'';
    const refs=(q.revRefs||[]).slice();
    if(!request&&!refs.length)return toast('请写一句修改要求，或添加参考物');
    if(q.busy)return;
    q.note=request;q.busy=true;
    const btn=wb$('page').querySelector('[data-a=fastRevise]');
    if(btn){btn.disabled=true;btn.textContent='正在修改…'}
    try{
      const history=q.history||[],draft=q.draft,path='/works/'+q.id;
      const isCoverOnly=/^只改封面/.test(request)||(/^(?:封面|把封面)/.test(request)&&!/第[一二三四1234]幕|正文|分镜|文案/.test(request));
      const hasCover=!!q.coverVersion&&q.coverVersion===q.version;
      const attachments={};
      if(refs.length){
        const holder={draft:{},images:{}};
        for(const r of refs){
          if(+r.role===0)holder.images.logo=r.img;
          else if(+r.role===1)holder.images.bg=r.img;
          else{holder.images.reference=r.img;holder.draft.referenceRole=+r.role===2?'person':'style'}
        }
        await storeImages(holder);
        Object.assign(attachments,holder.draft);
      }
      let r={reply:'',proposal:null};
      if(request&&!isCoverOnly){
        const m=/只(?:改|修改|调整|重写)?第?([一二三四1234])幕/.exec(request);
        const scope=m?(Number(m[1])||' 一二三四'.indexOf(m[1])):0;
        r=await api('/direct',{draft,request,scope,history,initial:false});
        if(!visible(q))return;
      }
      const turns=[...history,{who:'我',text:request||'（上传参考物）'},{who:'导演',text:r.reply||'已应用参考物'}].slice(-12);
      // Cover-only instructions (including title, style, subject) go through the cover reprint
      // pipeline; they must not re-run the whole script or touch the existing video's copy.
      if(isCoverOnly&&hasCover&&!Object.keys(attachments).length){
        const state=await api(path+'/reprint',{version:q.version,coverRevision:q.coverRevision||0,redraw:request});
        Object.assign(q,state,{history:turns,note:'',message:'已按你的要求重绘封面，正在生成…',revRefs:[]});
        toast('已提交封面重绘');
        return;
      }
      if(!r.proposal&&!Object.keys(attachments).length){q.message=r.reply;return}
      const next=structuredClone(r.proposal||draft);
      Object.assign(next,attachments);
      const saved=await api(path,{version:q.version,draft:next,history:turns},'PUT');
      Object.assign(q,saved,{history:turns,draft:next,note:'',message:r.reply||'已应用参考物，正在重新生成',revRefs:[]});
      for(const x of refs)try{URL.revokeObjectURL(x.url)}catch{}
      const job=await api(path+'/render',{version:q.version});
      Object.assign(q,job);
      // A mixed request can also change the cover; if it has a cover title cue, reprint it too.
      if(hasCover&&/封面标题|封面上的字|封面文案|封面换成|封面改/.test(request)){
        toast('文案与动画已提交，封面将随终稿一起更新');
      }
    }catch(e){q.message=e.message;q.error=e.message}
    finally{q.busy=false;if(visible(q))showQuick()}
  }
  document.addEventListener('click',async e=>{
    const k=e.target.closest('[data-a]')?.dataset.a;
    if(!k?.startsWith('fast'))return;
    e.stopImmediatePropagation();e.preventDefault();
    const q=quick;
    if(!q)return;
    const free=k==='fastPreview'||k==='fastCover'||k==='fastDownload'||k==='fastCopy'||k==='fastSet'||k==='fastSavePage'||k==='fastBreed'||k==='fastBreedClose'||k==='fastLog'||k.startsWith('fastTitle');
    if(!free&&q.busy)return;
    if(wb$('fastText'))q.note=wb$('fastText').value;
    const stream=file=>workMedia(q,file);
    try{
      if(k==='fastRefPick')return wb$('fastRefFile')?.click();
      if(k==='fastRefClear'){for(const r of q.revRefs||[])try{URL.revokeObjectURL(r.url)}catch{};q.revRefs=[];return showQuick()}
      if(k.startsWith('fastRefDel:')){const i=Number(k.slice(11));const gone=(q.revRefs||[]).splice(i,1)[0];if(gone)try{URL.revokeObjectURL(gone.url)}catch{};return showQuick()}
      if(k==='fastEdit')return enter(q.draft,{coverIssue:q.coverIssue,coverVersion:q.coverVersion,coverRevision:q.coverRevision,id:q.id,version:q.version,history:q.history||[],delivered:q.delivered},q.images);
      if(k==='fastDownload'||k==='fastCover'){
        const movie=k==='fastDownload',file=movie?'movie':'cover',label=movie?'视频':'封面';
        if(!movie&&q.coverVersion!==q.version)return toast('请先生成封面');
        const btn=e.target.closest('[data-a]'),original=btn.innerHTML;
        if(btn.disabled)return;
        btn.disabled=true;btn.textContent='正在检查'+label+'…';
        const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),10000);
        try{
          // A native download does not expose its HTTP errors to this page. Check one byte first.
          const response=await fetch(prefix+'/works/'+q.id+'/'+file,{
            headers:{Authorization:'Bearer '+token,Range:'bytes=0-0'},
            signal:ctrl.signal,cache:'no-store',redirect:'error'
          });
          response.body?.cancel().catch(()=>{});
          if(!visible(q)||!btn.isConnected)return;
          if(response.status===401||response.status===403)return toast('登录已失效或无权限，请重新登录后再试');
          if(response.status===404)return toast(label+'文件不存在，请刷新作品或重新生成');
          if(!response.ok||!response.headers.get('Content-Type')?.startsWith(movie?'video/mp4':'image/png'))
            return toast(label+'暂时无法下载，请稍后重试');
          const a=document.createElement('a');a.href=stream(file);a.download=movie?'孢子AI.mp4':'孢子AI-cover.png';
          document.body.appendChild(a);a.click();a.remove();
          toast('已请求下载'+label+'，请查看浏览器下载列表');
        }catch{
          if(visible(q)&&btn.isConnected)toast(ctrl.signal.aborted?'检查超时，请重试':'网络异常，请重试');
        }finally{
          clearTimeout(timer);btn.disabled=false;btn.innerHTML=original;
        }
        return;
      }
      const path='/works/'+q.id,canvas=wb$('fastPoster');
      if(k==='fastLog'){
        Object.assign(logState,{source:'server',publish:true,level:'all',q:q.id});
        return openLogs();
      }
      if(k==='fastSet'){
        if(q.packing)return toast('正在打包，请稍候…');
        q.packing=true;
        const btn=wb$('page').querySelector('[data-a="fastSet"]'),label=btn?btn.innerHTML:'';
        if(btn){btn.disabled=true;btn.textContent='正在打包…'}
        toast('正在打包，完成后会自动下载');
        const progress=text=>{const b=wb$('page').querySelector('[data-a="fastSet"]');if(b)b.textContent='正在打包 · '+text};
        try{await downloadSet(q,progress);toast('已开始下载')}
        catch(err){toast(err.message||'打包失败')}
        finally{q.packing=false;const b=wb$('page').querySelector('[data-a="fastSet"]');if(b){b.disabled=false;b.innerHTML=label}}
        return;
      }
      if(k==='fastCopy'||k.startsWith('fastTitle')){
        const value=k==='fastCopy'?[q.draft.title,...q.draft.slides.map(s=>[s.head.replace(/\n/g,''),s.body].join('\n'))].join('\n\n'):q.draft.alternatives[Number(k.slice(9))];
        try{await navigator.clipboard.writeText(value);toast('已复制')}catch{const lines=value.split(String.fromCharCode(10));const out=[];for(let i=0;i<lines.length;i++){out.push(lines[i]);if(i<lines.length-1)out.push(String.fromCharCode(13,10));}const bytes=new TextEncoder().encode(out.join(''));save(new Blob([bytes],{type:'text/plain;charset=utf-8'}),'bitboth.txt');toast('剪贴板不可用，已改为下载文案文件')}return;
      }
      if(k==='fastPreview'){
        const v=wb$('fastPlayer');
        q.pageIndex=0;
        if(v){
          v.hidden=!v.hidden;
          if(v.hidden){v.pause();drawCoverOnCanvas(q)}
          else v.play().catch(()=>{});
        }else drawCoverOnCanvas(q);
        return;
      }
      if(k.startsWith('fastPage')){
        const i=Number(k.slice(8));q.pageIndex=i;
        const img=await localImage(await fetchFile(path+'/page'+i));
        if(canvas.isConnected&&q.pageIndex===i)canvas.getContext('2d').drawImage(img,0,0);
        return;
      }
      if(k==='fastSavePage'){
        if(!q.pageIndex)return toast('请先选择要保存的页');
        const a=document.createElement('a');a.href=stream('page'+q.pageIndex);a.download='page-'+q.pageIndex+'.png';document.body.appendChild(a);a.click();a.remove();
        return;
      }
      if(k==='fastCover'){
        if(q.coverVersion!==q.version)return toast('请先生成封面');
        const a=document.createElement('a');a.href=stream('cover');a.download='孢子AI-cover.png';document.body.appendChild(a);a.click();a.remove();
        return;
      }
      if(k==='fastBreed'){q.breedBox=!q.breedBox;q.breedCount=q.breedCount||2;const s=wb$('breedSlot');if(s)s.innerHTML=breedBoxHtml(q);return}
      if(k==='fastBreedClose'){q.breedBox=false;const s=wb$('breedSlot');if(s)s.innerHTML='';return}
      if(k==='fastBreedGo'){
        // Read the current selection before replacing the form with its busy state.
        const count=Number(wb$('breedCount')?.value);
        if(!COUNTS.includes(count))return toast('请重新选择繁衍数量');
        q.breedCount=count;
        q.busy=true;
        const slot=()=>wb$('breedSlot');
        if(slot())slot().innerHTML=breedBoxHtml(q);
        try{
          const r=await api(path+'/breed',{version:q.version,count,requestId:randomId(),web:online,direction,artDirection,aiPlate,referenceRole:q.draft?.referenceRole||'style'});
          q.breedResult=(r.items||[]).map((item,i)=>({...item,name:r.angles?.[i]?.title||item.name}));
          await loadProjects();
          toast(`已按角度提交 ${q.breedResult.filter(x=>x.id).length} 条繁衍视频`);
        }catch(err){if(err.status===402)return openPayment();toast(err.message||'繁衍失败')}
        finally{q.busy=false;if(visible(q)&&slot())slot().innerHTML=breedBoxHtml(q)}
        return;
      }
      if(k==='fastResearch'||k==='fastVariant'){
        q.busy=true;
        try{
          if(k==='fastVariant')q.redraw=wb$('fastText')?.value.trim()||'重新生成封面';
          if(k==='fastResearch'&&!confirm('从原选题前 240 字提取检索词并发送至外部搜索服务，重新撰稿后将更新此作品。继续吗？'))return;
          const action=k==='fastResearch'?'replan':'reprint';
          const state=await api(path+'/'+action,{version:q.version,coverRevision:q.coverRevision||0,redraw:q.redraw||''});
          Object.assign(q,state,{pageIndex:0,coverImg:null,note:q.redraw||''});
          if(k==='fastVariant')q.history=[...(q.history||[]),{who:'我',text:q.redraw},{who:'导演',text:'已提交封面重绘'}].slice(-12);
          if(visible(q))await latest(q);
        }finally{q.busy=false;const b=wb$('page').querySelector('[data-a=fastRevise]');if(b){b.disabled=false;b.textContent='修改并生成'}}
        return;
      }
      if(k==='fastRevise')return await reviseQuick(q);
      if(k==='fastBack'){online=q.draft.web===true;brief=q.prompt||q.draft.brief;speed=q.draft.slides.length*3;videoStyle=q.draft.style||'auto';homeImg=q.images.bg;mode=outputs.indexOf(q.output||q.draft.output||"video");direction=q.direction||q.draft.direction||'';return go('home')}
      if(k==='fastRetry'){
        if(!q.id)return await queueQuick(q);
        if(q.network){q.network=false;return await latest(q)}
        q.busy=true;
        try{
          const action=q.quick&&!q.planned&&q.delivered?'replan':q.delivered?'render':'retry';
          Object.assign(q,await api('/works/'+q.id+'/'+action,{version:q.version}));
          if(visible(q))showQuick();
        }finally{q.busy=false}
      }
    }catch(err){if(err.status===402)return openPayment();toast(err.message)}
  },true);
  const quickStyle=document.createElement('style');
  quickStyle.textContent=`
  .lookup,.coverCard{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin:14px 0 6px;padding:12px;background:#f4f7f4;border-radius:14px;font-size:14px;color:#165042}
  .batchCount{display:flex;align-items:center;gap:8px;font-size:14px;color:#165042;font-weight:650;white-space:nowrap}.batchCount select{padding:9px 12px;border:1px solid #d9e0da;border-radius:9px;background:#fcfdfa;font-size:14px;color:#152b25}
  .lookup input{accent-color:#156b56}.lookup label{font-weight:650}.lookup small,.coverCard small{color:#586961}.coverCard img{width:75px;display:block;border-radius:6px}.coverCard button{padding:5px;background:transparent;color:#135649}
  .reportLine{margin-top:18px;color:#176453;font-size:14px}.fastStage details{max-width:100%}.fastStage details summary{padding:7px 0}.fastStage .screen video[hidden]{display:none}
  #home .hero{max-width:930px;margin:clamp(30px,8vh,110px) auto 52px}
  #home .hero h1{font-size:clamp(30px,3vw,44px);letter-spacing:-1px}
  #home .compose{box-shadow:0 12px 48px #123e3310;border-radius:24px;padding:19px 22px}
  #home #brief{min-height:148px;font-size:18px}#home .tools .row{gap:6px}
  #home .tools .row button,#home .tools select{font-size:14px}
  #home .extras{padding:10px 6px 2px;font-size:13px;color:#606760}#home .extras summary{cursor:pointer}
  .fastStage{max-width:980px;margin:clamp(25px,7vh,76px) auto;display:grid;align-items:center;grid-template-columns:minmax(250px,38%) minmax(0,1fr);gap:clamp(22px,5vw,78px)}
  .fastStage h1{font-size:clamp(24px,2.2vw,36px);line-height:1.38;overflow-wrap:anywhere;margin:14px 0}.fastStage article{min-width:0}
  .fastStage .screen{width:100%;max-width:39vh;justify-self:center;aspect-ratio:9/16;position:relative;display:grid;place-items:center;overflow:hidden;border-radius:22px;background:radial-gradient(ellipse at 63% 34%,#246859,#0c342d 60%,#08211d);box-shadow:0 24px 45px #08231b1c}
  .fastStage .screen video{width:100%;height:100%;position:absolute;inset:0;object-fit:contain;background:#0c1110}
  .fastStage .screen .videoSpin{position:absolute;width:34px;height:34px;border:3px solid #ffffff30;border-top-color:#a9f3cd;border-radius:50%;animation:spin 1s linear infinite;z-index:2}
  @keyframes spin{to{transform:rotate(360deg)}}
  .fastStage .screen .videoMsg{position:absolute;bottom:12%;font-size:12px;color:#cfe7dd;z-index:2}
  .fastStage canvas,.fastStage video{width:100%;height:100%;position:absolute;inset:0}
  .fastStage .screen span{color:#bddcd1;position:absolute;bottom:10%;font:500 11px sans-serif;letter-spacing:2px}
  .fastStage .reply{margin:26px 0 12px;border:1px solid #dbe0da;padding:16px;background:#fff;border-radius:18px}
  .fastStage textarea{width:100%;line-height:1.6;border:none;padding:12px 0;resize:vertical;min-height:80px}
  .fastStage .revRefs{margin:8px 0 4px;display:flex;flex-direction:column;gap:8px}
  .breedBox{margin:14px 0 4px;background:#f4f7f4}.breedBox .row{margin-top:12px}.breedResult{margin-top:12px;display:flex;flex-direction:column;gap:6px;max-height:260px;overflow:auto}  .fastStage .revRefs .row{margin-top:0;gap:8px;align-items:center}
  .fastStage .revRefs small{color:#586961;font-size:12px}
  .fastStage .revHistory{margin-top:12px;border-top:1px solid #e6eae4;padding-top:8px;color:#526059;font-size:13px}.fastStage .revHistory p{margin:4px 0}
  .revRefItem{display:flex;align-items:center;gap:10px;background:#f4f7f4;border-radius:10px;padding:6px 8px}
  .revRefItem img{width:54px;height:54px;object-fit:cover;border-radius:6px;display:block}
  .revRefItem select{padding:6px 8px;border:1px solid #d9e0da;border-radius:8px;background:#fcfdfa;font-size:13px}
  .fastStage .row{margin-top:22px;gap:9px}.fastStage p,.fastStage details{margin:18px 0 10px;overflow-wrap:anywhere}
  .fastStage details{color:#526059;font-size:14px}.fastStage summary{cursor:pointer}.fastStage a{color:#186753}
  .fastStage .timeline{display:flex;gap:9px;margin:32px 0 17px;font-size:13px}.timeline span{flex:1;color:#8e988f;border-top:4px solid #e2e5e0;padding-top:10px}.timeline span.running{color:#166651;border-color:#16715a}
  .fastPulse{display:flex;gap:8px;align-items:center;height:74px}.fastPulse i{display:block;width:7px;height:100%;background:#a9f3cd;animation:wave 1.2s ease-in-out infinite alternate;border-radius:8px}.fastPulse i:nth-child(2n){animation-delay:-.55s}.fastPulse i:nth-child(3){animation-delay:-1s;background:#ffc689}
  @keyframes wave{0%{transform:scaleY(.25)}100%{transform:scaleY(1)}}
  @media(max-width:800px){.fastStage{grid-template-columns:1fr;max-width:510px}.fastStage .screen{width: min(65vw,26vh)}.fastStage article{text-align:left}.fastStage .row button{font-size:14px;padding:10px}.fastStage .timeline{font-size:12px}#home .compose{padding:13px}}
  @media(prefers-reduced-motion:reduce){.fastPulse i{animation:none}}
  `;
  document.head.appendChild(quickStyle);

  /* ---------------------------------------------------------------- 管理员运行日志（详细） */
  const logState = { publish:false, epoch:0, source: "server", level: "all", lines: "300", order: "asc", q: "", auto: true, timer: null, data: null };
  const LOG_LEVEL_LABEL = { log: "信息", warn: "警告", error: "错误", crash: "崩溃", exit: "退出", raw: "原始" };
  const logStatusClass = (s) => s >= 500 ? "s5" : s >= 400 ? "s4" : s >= 300 ? "s3" : "s2";
  const fmtBytes = (n) => { const b = Number(n) || 0; return b < 1024 ? b + " B" : b < 1048576 ? (b / 1024).toFixed(1) + " KB" : (b / 1048576).toFixed(2) + " MB"; };
  const fmtNum = (n) => Number(n || 0).toLocaleString("zh-CN");
  function ensureLogDialog() {
    if (wb$("wbLogs")) return;
    const d = document.createElement("dialog");
    d.id = "wbLogs";
    d.innerHTML = `<div class="logHead"><div><b>运行日志（管理员）</b><span id="logSummary" class="logSummary">读取中…</span></div><button type="button" class="small outline" id="logClose">关闭</button></div>
      <div class="logBar">
        <select id="logSource" class="field" aria-label="日志文件"><option value="server">服务日志 server.log</option><option value="old">上一份 server.log.old</option><option value="radar">雷达日志 radar-daily.log</option></select>
        <select id="logLevel" class="field" aria-label="级别"><option value="all">全部级别</option><option value="error">错误 + 崩溃</option><option value="warn">警告</option><option value="info">普通 / 退出</option><option value="crash">崩溃</option></select>
        <select id="logLines" class="field" aria-label="条数"><option value="100">最近 100 条</option><option value="300" selected>最近 300 条</option><option value="800">最近 800 条</option><option value="2000">最近 2000 条</option></select>
        <select id="logOrder" class="field" aria-label="顺序"><option value="asc">时间正序</option><option value="desc">最新在前</option></select>
        <label class="logAuto"><input type="checkbox" id="logPublish"> 只看制作</label>
        <input id="logQ"  class="field" type="search" placeholder="作品编号 / 阶段 / 错误">
        <label class="logAuto"><input type="checkbox" id="logAuto" checked> 5 秒自动刷新</label>
        <button type="button" id="logRefresh" class="dark small">刷新</button>
        <button type="button" id="logExport" class="outline small">导出当前</button>
      </div>
      <div id="logList" class="logList" tabindex="0"></div>
      <div class="logFoot"><span>点击任意一行可展开/收起该条完整信息；「导出当前」下载当前筛选结果。</span><span id="logFileInfo"></span></div>`;
    document.body.appendChild(d);
    d.addEventListener("close", () => { clearInterval(logState.timer); logState.timer = null; });
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    wb$("logClose").addEventListener("click", () => d.close());
    wb$("logRefresh").addEventListener("click", () => loadLogs());
    wb$("logExport").addEventListener("click", exportLogs);
    wb$("logPublish").addEventListener('change',e=>{logState.publish=e.target.checked;loadLogs()});
    wb$("logSource").addEventListener("change", (e) => { logState.source = e.target.value; loadLogs(); });
    wb$("logLevel").addEventListener("change", (e) => { logState.level = e.target.value; loadLogs(); });
    wb$("logLines").addEventListener("change", (e) => { logState.lines = e.target.value; loadLogs(); });
    wb$("logOrder").addEventListener("change", (e) => { logState.order = e.target.value; loadLogs(); });
    wb$("logAuto").addEventListener("change", (e) => { logState.auto = e.target.checked; scheduleLogs(); });
    let logQTimer = null;
    wb$("logQ").addEventListener("input", (e) => { logState.q = e.target.value; logState.epoch++;logState.data=null;wb$('logExport').disabled=true;wb$('logList').textContent='正在筛选…';clearTimeout(logQTimer); logQTimer = setTimeout(loadLogs, 300); });
    wb$("logList").addEventListener("click", (e) => {
      const row = e.target.closest(".logRow");
      if (row) row.classList.toggle("open");
    });
  }
  function scheduleLogs() {
    clearInterval(logState.timer); logState.timer = null;
    if (logState.auto && wb$("wbLogs")?.open) logState.timer = setInterval(() => { if (wb$("wbLogs")?.open) loadLogs(true); }, 5000);
  }
  function logLineHtml(e) {
    const lv = e.level || "log";
    if(e.tag==='publish'&&e.event){
      const a=e.event;
      const stage=({queued:'已入队',keywords:'拆分选题',search:'访问来源',research:'检索汇总',draft:'起草',review:'终审',sources:'引用来源',cover:'封面',video:'视频',writing:'编稿',rendering:'合成'})[a.stage]||a.stage;
      const desc=({OK:'完成',ok:'有结果',empty:'没有命中',off:'仅用原稿',unavailable:'服务不可用',NOT_CONFIGURED:'未配置',RULES:'使用规则拆题',MODEL_CONFIG:'文本服务未配置',DRAFT_RETAINED:'保留初稿',REJECTED:'校验退回',INVALID_STORY:'分镜不合格',EMPTY_RESPONSE:'模型无返回',editorial:'编辑卡片',model:'模型成稿',extract:'原文摘编',ILLUSTRATED:'AI 插画',LAYOUT:'代码排版'})[a.code]||a.code;
      return `<div class="logRow hasDetail lv-${esc(lv)}"><span class="logTime">${esc(e.time)}</span><span class="logLv">v${esc(a.version)}</span><span class="logMain"><b>${esc(stage)}</b>　${esc(a.provider||'')} ${esc(desc)}${a.detail?' · '+esc(a.detail):''} ${a.count!=null?'· '+esc(a.count)+' 条':''}　累计 ${esc(a.elapsed)} ms　${esc(a.id)}</span><pre class="logDetail">${esc(e.msg)}</pre></div>`;
    }
    const body = e.method
      ? `<span class="logMethod">${esc(e.method)}</span> <span class="logPath">${esc(e.path || "")}</span> <span class="logStatus ${logStatusClass(Number(e.status) || 0)}">${esc(String(e.status))}</span> <span class="logMs">${esc(String(e.ms))}ms</span>`
      : `<span class="logMsg">${esc(e.msg || "")}</span>`;
    const details = [];
    if (e.method) details.push(`原始记录：${e.msg}`);
    if (e.detail && e.detail.length) details.push(...e.detail);
    return `<div class="logRow lv-${esc(lv)}${details.length ? " hasDetail" : ""}">
      <span class="logTime">${esc(e.time || "—")}</span>
      <span class="logLv">${esc(LOG_LEVEL_LABEL[lv] || lv)}</span>
      <span class="logMain">${body}</span>
      ${details.length ? `<pre class="logDetail">${esc(details.join("\n"))}</pre>` : ""}
    </div>`;
  }
  function renderLogs() {
    const d = logState.data; if (!d) return;
    const list = wb$("logList"); if (!list) return;
    const sumEl = wb$("logSummary");
    if (sumEl) sumEl.textContent = `共 ${fmtNum(d.total)} 条 · 匹配 ${fmtNum(d.matched)} 条 · 当前显示 ${fmtNum(d.returned)} 条 · 文件 ${fmtBytes(d.size)}${d.mtime ? " · 更新于 " + fmtTime(d.mtime) : ""}`;
    const fi = wb$("logFileInfo"); if (fi) fi.textContent = d.exists ? `来源：${d.label}` : "日志文件为空或不存在";
    if (!d.lines.length) { list.innerHTML = `<div class="logEmpty">${d.exists ? "没有匹配的日志行。" : "日志文件为空或不存在。"}</div>`; return; }
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 90;
    list.innerHTML = d.lines.map(logLineHtml).join("");
    if (d.order !== "desc" && nearBottom) list.scrollTop = list.scrollHeight;
  }
  async function loadLogs(auto = false) {
    if (!wb$("wbLogs")?.open) return;
    const epoch=++logState.epoch;
    if(!auto){logState.data=null;wb$('logExport').disabled=true;wb$('logList').textContent='正在读取…'}
    try {
      const qs = new URLSearchParams({ source: logState.source, level: logState.level, lines: logState.lines, order: logState.order });
      if(logState.publish)qs.set('tag','publish');
      if (logState.q.trim()) qs.set("q", logState.q.trim());
      const r = await wbApi("/api/admin/logs?" + qs.toString());
      if(epoch!==logState.epoch||!wb$('wbLogs')?.open)return;
      wb$('logExport').disabled=false;
      logState.data = r;
      renderLogs();
    } catch (e) {
      if(epoch!==logState.epoch)return;
      logState.data=null;
      const list = wb$("logList");
      if (list) list.innerHTML = `<div class="logEmpty">${esc(e.status === 403 ? "只有管理员可以查看运行日志（当前账号不是管理员）" : (e.message || "读取日志失败"))}</div>`;
      const sumEl = wb$("logSummary"); if (sumEl) sumEl.textContent = e.status === 403 ? "无权限" : "读取失败";
      if (!auto) { clearInterval(logState.timer); logState.timer = null; }
    }
  }
  function exportLogs() {
    const d = logState.data; if (!d || !d.lines) return toast("还没有日志可导出");
    const txt = d.lines.map((e) => (e.time ? `${e.time} [${e.level}] ` : "") + e.msg + (e.detail && e.detail.length ? "\n" + e.detail.join("\n") : "")).join("\n");
    save(new Blob([txt + "\n"], { type: "text/plain;charset=utf-8" }), `孢子AI-${d.source}-日志.txt`);
  }
  function openLogs() {
    if (!user || user.role !== "admin") return toast("只有管理员可以查看运行日志", "err");
    ensureLogDialog();
    const d = wb$("wbLogs");
    wb$('logPublish').checked=logState.publish;
    if (wb$("logSource")) wb$("logSource").value = logState.source;
    if (wb$("logLevel")) wb$("logLevel").value = logState.level;
    if (wb$("logLines")) wb$("logLines").value = logState.lines;
    if (wb$("logOrder")) wb$("logOrder").value = logState.order;
    if (wb$("logQ")) wb$("logQ").value = logState.q;
    if (wb$("logAuto")) wb$("logAuto").checked = logState.auto;
    clearInterval(logState.timer); logState.timer = null;
    wb$("wbAcct")?.close();
    if (!d.open) d.showModal();
    loadLogs();
    scheduleLogs();
  }
  const logStyle = document.createElement("style");
  logStyle.textContent = `
  #wbLogs{width:min(95vw,1180px);max-width:none;height:min(92vh,900px);max-height:92vh;padding:0;display:none;flex-direction:column;border-radius:16px;background:#f8f8f5;color:#1b2520;border:1px solid #d5dcd6;overflow:hidden;box-shadow:0 30px 80px #0a1b1555}
  #wbLogs[open]{display:flex}
  #wbLogs .logHead{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;border-bottom:1px solid #e0e5df;background:#fff;flex-shrink:0}
  #wbLogs .logHead b{font-size:16px}
  #wbLogs .logSummary{margin-left:14px;font-size:12px;color:#5b655f}
  #wbLogs .logBar{display:flex;flex-wrap:wrap;align-items:center;gap:7px;padding:10px 14px;border-bottom:1px solid #e0e5df;background:#f1f3ee;flex-shrink:0}
  #wbLogs .logBar .field{margin:0;width:auto;min-width:92px;padding:7px 9px;font-size:13px;border:1px solid #cfd8d1;border-radius:8px;background:#fff}
  #wbLogs #logQ{flex:1;min-width:170px}
  #wbLogs .logAuto{display:inline-flex;align-items:center;gap:5px;font-size:12px;color:#3f4a44;margin:0;white-space:nowrap}
  #wbLogs .logAuto input{width:auto;margin:0}
  #wbLogs .logList{flex:1;min-height:0;overflow:auto;background:#0c1513;color:#d8e6de;font:12.5px/1.65 ui-monospace,SFMono-Regular,Menlo,Consolas,"Cascadia Code",monospace;padding:6px 0;outline:none}
  #wbLogs .logRow{display:grid;grid-template-columns:148px 54px minmax(0,1fr);gap:8px;padding:4px 14px;border-bottom:1px solid #16231f;align-items:start}
  #wbLogs .logRow.hasDetail{cursor:pointer}
  #wbLogs .logRow:hover{background:#10211d}
  #wbLogs .logTime{color:#7f9a90;white-space:nowrap;font-size:12px}
  #wbLogs .logLv{color:#9fb7ad;font-size:11px;text-align:center;border-radius:5px;padding:0 4px;background:#1a2c27;white-space:nowrap}
  #wbLogs .logRow.lv-error{background:#2a1212aa}
  #wbLogs .logRow.lv-error .logLv,#wbLogs .logRow.lv-crash .logLv{background:#5a1d1d;color:#ffb4b4}
  #wbLogs .logRow.lv-warn .logLv{background:#4d3b13;color:#ffd58a}
  #wbLogs .logRow.lv-crash{background:#361010cc}
  #wbLogs .logMain{overflow-wrap:anywhere;white-space:pre-wrap}
  #wbLogs .logMethod{color:#8ee8b5;font-weight:700}
  #wbLogs .logPath{color:#d8e6de}
  #wbLogs .logStatus{padding:0 5px;border-radius:4px;font-weight:700}
  #wbLogs .logStatus.s2{background:#143a2c;color:#8ef0bd}
  #wbLogs .logStatus.s3{background:#143543;color:#8bd7f5}
  #wbLogs .logStatus.s4{background:#4a3812;color:#ffd27d}
  #wbLogs .logStatus.s5{background:#54191b;color:#ffadad}
  #wbLogs .logMs{color:#89a69b}
  #wbLogs .logDetail{display:none;grid-column:2/-1;margin:4px 0 4px;padding:8px 10px;border-left:2px solid #31594b;background:#0a1311;color:#b8c9c0;white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
  #wbLogs .logRow.open .logDetail{display:block}
  #wbLogs .logEmpty{padding:30px;text-align:center;color:#8aa298}
  #wbLogs .logFoot{display:flex;justify-content:space-between;gap:12px;padding:8px 16px;border-top:1px solid #e0e5df;background:#fff;font-size:12px;color:#5b655f;flex-shrink:0}
  @media(max-width:720px){#wbLogs{width:98vw;height:94vh}#wbLogs .logRow{grid-template-columns:1fr;gap:2px;padding:6px 10px}#wbLogs .logDetail{grid-column:1;-1}#wbLogs .logHead,#wbLogs .logBar{padding:9px 10px}#wbLogs .logSummary{display:block;margin:4px 0 0}#wbLogs .logFoot{flex-direction:column;gap:3px}}
  `;
  document.head.appendChild(logStyle);

  /* ---------------------------------------------------------------- 启动 */
  function initDom() {
    if (!wb$("wbPick")) {
      const inp = document.createElement("input");
      inp.id = "wbPick"; inp.type = "file"; inp.accept = "image/png,image/jpeg,image/webp"; inp.hidden = true;
      document.body.appendChild(inp);
    }
  }
  const wbStyle = document.createElement("style");
  wbStyle.textContent = `.logo .wb-mark{width:36px;height:auto;border-radius:0;display:block}.wb-user{font-size:12px;color:var(--sub)}.linkBtn{border:0;background:transparent;padding:0;color:#186753;font-weight:600;cursor:pointer;text-decoration:underline}`;
  document.head.appendChild(wbStyle);
  document.addEventListener("cancel",e=>{if(e.target.id==="wbAuth")resume=null},true);
  brief='';
  const initialRoute=hashRoute();
  initDom();
  go(typeof page === "string" ? page : "home");
  wbRefresh().then(()=>openRoute(initialRoute)).catch(() => {});
})();
