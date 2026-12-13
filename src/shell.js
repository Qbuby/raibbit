/* =========================================================================
   合并版外壳逻辑：视图切换 · 流水线选题 · 文案工坊（douyin-viral-news 技能）
   ========================================================================= */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));

  const LS_ITEM = "pipeline_item_v1";
  const LS_ACCT = "pipeline_acct_v1";
  const LS_DELIV = "pipeline_deliv_v1";
  const LS_VIEW = "pipeline_view_v1";

  const store = {
    view: "radar",
    item: null,
    form: "4p",
    tone: "safe",
    topic: "research",   // 选题类型：research / industry / debunk / data / policy / other
    angle: "",        // 一键出片选定的角度，会写进模型提示词
    deliv: null,
    busy: false
  };

  /* ---------------------------------------------------------------------
     基础工具
     --------------------------------------------------------------------- */
  function lsGet(k, fb) {
    try { const v = window.localStorage.getItem(k); return v == null ? fb : v; } catch (e) { return fb; }
  }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
  function lsJson(k, fb) {
    try { const v = JSON.parse(lsGet(k, "")); return v == null ? fb : v; } catch (e) { return fb; }
  }

  function toast(msg, type = "info") {
    if (window.RadarBridge && window.RadarBridge.toast) { window.RadarBridge.toast(msg, type); return; }
    const stack = $("radarToastStack");
    if (!stack) return;
    const el = document.createElement("div");
    el.className = "px-4 py-2.5 rounded-xl bg-panel/95 border border-line border-l-4 shadow-2xl text-xs font-bold border-l-gold text-amber-100";
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => { el.style.opacity = "0"; setTimeout(() => el.remove(), 300); }, 2800);
  }

  function copyText(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  /** 去掉 [圈]/[红线] 等标注后的纯文字 */
  function stripMarkup(raw) {
    return String(raw || "")
      .replace(/\[\/?(圈|红线|红|黑|金|绿|荧光|描边|黄底|蓝底|红底|黑底|白字|投影)\]/g, "")
      .replace(/\[\/?(字|边|底|样|色)(?:[^\]]*)?\]/g, "");
  }
  function plainLen(raw) {
    return Array.from(stripMarkup(raw).replace(/\s+/g, "")).length;
  }

  /* ---------------------------------------------------------------------
     视图切换
     --------------------------------------------------------------------- */
  function switchView(v) {
    if (!["onetake", "tasks", "radar", "copy", "video"].includes(v)) v = "tasks";
    // 爆料雷达只有管理员能进：非管理员的浏览器里不该存在摘要数据
    if (v === "radar" && window.RaibbitAuth && !window.RaibbitAuth.isAdmin()) {
      toast("爆料雷达只有管理员可用", "info");
      v = "tasks";
    }
    store.view = v;
    store.level = v === "tasks" ? 1 : 2;   // 1 = 任务大厅（一级），2 = 工作区（二级）
    lsSet(LS_VIEW, v);
    document.querySelectorAll(".app-view").forEach((el) => {
      el.classList.toggle("active", el.id === `view-${v}`);
    });
    document.querySelectorAll(".app-step").forEach((b) => {
      b.classList.toggle("active", b.dataset.view === v);
    });
    // 层级切换要在 class 落定之后：面包屑 / 工具按钮按当前视图显隐
    if (window.RaibbitAuth && window.RaibbitAuth.renderLevel) window.RaibbitAuth.renderLevel(`view-${v}`);
    if (v === "copy") {
      refreshPickList();
      refreshKeyNote();
      renderTaskBar();
    } else if (v === "video") {
      if (window.StudioBridge) { window.StudioBridge.sync(); rvSync(); }
    } else if (v === "onetake") {
      otRenderItems();
    } else if (v === "tasks") {
      if (window.RaibbitAuth) window.RaibbitAuth.refresh();
    }
    // 视频工坊把 body 设成了 height:100% + overflow-x:hidden，body 自身就是滚动容器，
    // 只复位 window 是不够的，必须三个容器一起归零，否则外壳导航会盖住工坊顶栏。
    try {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    } catch (e) {}
  }

  /* ---------------------------------------------------------------------
     任务（= 爆料）：认领后灌进工坊，工坊顶部显示任务条
     --------------------------------------------------------------------- */
  /** 把一条已认领的任务灌进文案工坊（标题 + 摘要 + 信源） */
  function adoptTask(task, opts = {}) {
    if (!task) return;
    const extra = [
      task.contrastLine ? `一句话反差：${task.contrastLine}` : "",
      task.memeHook ? `共鸣点：${task.memeHook}` : "",
      task.aiReason ? `主编点评：${task.aiReason}` : ""
    ].filter(Boolean).join("\n");
    setItem({
      id: task.id, titleZh: task.title, titleEn: task.title,
      date: task.date, sourceName: task.sourceName, url: task.url,
      summaryZh: [task.summary || "", extra].filter(Boolean).join("\n"),
      summaryEn: ""
    }, true);
    // 任务自带解读角度：写进 store.angle，生成时标题与 4P 围绕它写
    if (task.angle && task.angle.title) {
      store.angle = `${task.angle.title}${task.angle.contrast ? "｜反差：" + task.angle.contrast : ""}${task.angle.audience ? "｜受众：" + task.angle.audience : ""}${task.angle.risk ? "｜注意：" + task.angle.risk : ""}`;
    }
    renderTaskBar();
    if (!opts.reopen) {
      switchView("copy");
      toast("任务已带入工坊，做完在审核台点「提交交付」", "ok");
    } else {
      switchView("video");
    }
  }

  /** 工坊顶部的任务条：显示当前任务与「提交交付」 */
  function renderTaskBar() {
    const bar = $("cwTaskBar");
    if (!bar) return;
    const auth = window.RaibbitAuth;
    const t = auth && auth.currentTask ? auth.currentTask() : null;
    if (!t) { bar.hidden = true; return; }
    bar.hidden = false;
    const st = { open: "待认领", claimed: "制作中", submitted: "已提交待审核", approved: "已采纳", rejected: "未通过" }[t.status] || t.status;
    bar.innerHTML = `
      <div class="tk-top">
        <span class="tk-status st-${esc(t.status)}">${esc(st)}</span>
        <span class="tk-meta">任务 · ${esc(t.sourceName || "未标注信源")} · ${esc(t.date || "")}</span>
        ${t.reward ? `<span class="tk-reward">奖励 ${esc(t.reward)} 积分</span>` : ""}
      </div>
      <div class="tk-title">${esc(t.title)}</div>
      <div class="flex-row" style="margin-top:8px;">
        ${t.status === "claimed" ? `<button type="button" class="btn btn-gold btn-xs" id="cwBtnSubmitTask">提交交付</button>` : ""}
        <button type="button" class="btn btn-xs" id="cwBtnLeaveTask">退出任务</button>
      </div>`;
    const sub = $("cwBtnSubmitTask");
    if (sub) sub.addEventListener("click", submitTask);
    const leave = $("cwBtnLeaveTask");
    if (leave) leave.addEventListener("click", () => { auth.clearCurrent(); renderTaskBar(); });
  }

  async function submitTask() {
    const auth = window.RaibbitAuth;
    if (!auth) return;
    const pid = (window.RaibbitAssets && localStorage.getItem("raibbit_project_id")) || "";
    try {
      // 先存一次工程，保证交付里带的是最新版本
      if (window.RaibbitAssets && window.RaibbitAssets.saveProject) await window.RaibbitAssets.saveProject(true);
      const finalId = (localStorage.getItem("raibbit_project_id") || pid) || "";
      const r = await auth.submitCurrent(finalId);
      if (r && r.task) { toast("已提交交付，等管理员审核", "ok"); await auth.refresh(); renderTaskBar(); }
    } catch (e) {
      toast(e.message || "提交失败", "err");
    }
  }

  /* ---------------------------------------------------------------------
     选题：雷达 → 文案工坊
     --------------------------------------------------------------------- */
  function setItem(item, silent) {
    if (!item) return;
    store.angle = "";   // 换选题后旧角度作废（一键出片会在 setItem 之后重新写入）
    store.item = {
      id: item.id || "",
      title: item.titleZh || item.titleEn || "",
      titleEn: item.titleEn || "",
      date: item.date || "",
      sourceName: item.sourceName || "",
      url: item.url || "",
      summary: item.summaryZh || item.summaryEn || "",
      contrastLine: item.contrastLine || "",
      memeHook: item.memeHook || "",
      aiReason: item.aiReason || ""
    };
    lsSet(LS_ITEM, JSON.stringify(store.item));
    fillFormFromItem();
    refreshChip();
    if (!silent) {
      toast("已带入选题：" + String(store.item.title).slice(0, 22), "ok");
      switchView("copy");
    }
  }

  function fillFormFromItem() {
    const it = store.item || {};
    $("cwTitle").value = it.title || "";
    $("cwDate").value = it.date || "";
    $("cwSource").value = it.sourceName || "";
    $("cwUrl").value = it.url || "";
    const extra = [it.contrastLine ? `一句话反差：${it.contrastLine}` : "", it.memeHook ? `共鸣点：${it.memeHook}` : "", it.aiReason ? `主编点评：${it.aiReason}` : ""].filter(Boolean).join("\n");
    $("cwSummary").value = [it.summary || "", extra].filter(Boolean).join("\n");
    $("cwHints").value = it.hints || "";
    $("cwSrcBadge").textContent = it.sourceName ? `${it.sourceName} · ${it.date || "无日期"}` : "手动选题";
  }

  function refreshChip() {
    const chip = $("appItemChip");
    if (!chip) return;
    const t = store.item && store.item.title ? store.item.title : "";
    chip.textContent = t ? t.slice(0, 26) : "未选选题";
    chip.classList.toggle("has", Boolean(t));
    chip.title = t || "未选选题";
  }

  function refreshPickList() {
    const sel = $("cwPick");
    if (!sel) return;
    const items = (window.RadarBridge && window.RadarBridge.getItems) ? window.RadarBridge.getItems() : [];
    const sorted = [...items].sort((a, b) => (Number(b.aiCurated) - Number(a.aiCurated)) || (b.score - a.score));
    const opts = ['<option value="">— 手动填写，或从雷达已抓情报中选一条 —</option>'];
    sorted.slice(0, 80).forEach((it) => {
      const tag = it.aiCurated ? `[${it.aiTier || "A"}级] ` : `[${it.score}分] `;
      const label = `${tag}${it.titleZh || it.titleEn}`.slice(0, 70);
      opts.push(`<option value="${esc(it.id)}">${esc(label)}</option>`);
    });
    sel.innerHTML = opts.join("");
    if (store.item && store.item.id) sel.value = store.item.id;
  }

  /* ---------------------------------------------------------------------
     账号状态（每次任务先确认，存本地）
     --------------------------------------------------------------------- */
  const ACCT_FIELDS = ["cwPunish", "cwUnread", "cwCert", "cwShop", "cwMount", "cwLimited"];
  const TOPIC_FIELDS = ["cwTopic"];
  function saveAcct() {
    const o = {};
    [...ACCT_FIELDS, ...TOPIC_FIELDS].forEach((id) => { o[id] = $(id).value; });
    lsSet(LS_ACCT, JSON.stringify(o));
  }
  function loadAcct() {
    const o = lsJson(LS_ACCT, {});
    [...ACCT_FIELDS, ...TOPIC_FIELDS].forEach((id) => { if (o[id]) $(id).value = o[id]; });
    store.topic = $("cwTopic").value || "research";
  }
  function acctText() {
    const map = {
      cwPunish: { unknown: "不确定", yes: "仍在处罚期", no: "不在处罚期" },
      cwUnread: { unknown: "不确定", yes: "有未读处罚", no: "无未读处罚" },
      cwCert: { none: "无医疗健康认证", personal: "个人医疗健康认证", org: "机构认证" },
      cwShop: { none: "无抖店医疗经营资质", yes: "有抖店医疗经营资质" },
      cwMount: { none: "未挂商品/组件", yes: "已挂商品/组件" },
      cwLimited: { unknown: "不确定", yes: "已被限流/自见", no: "流量正常" }
    };
    return ACCT_FIELDS.map((id) => `${$(id).previousElementSibling ? $(id).closest(".field").querySelector(".field-lbl span").textContent : id}=${map[id][$(id).value] || $(id).value}`).join("；");
  }

  /* ---------------------------------------------------------------------
     交付物数据结构
     --------------------------------------------------------------------- */
  function emptyDeliv() {
    return {
      tier: "", tierReason: "", tierRisks: "",
      facts: [],
      titles: { A: [], B: [], C: [], D: [] },
      titleNotes: { A: "", B: "", C: "", D: "" },
      titlePick: "",
      ps: [{ hook: "", body: "", visual: "", card: null }],
      voice: "",
      pub: { caption: "", cover: "", tags: "", pinned: "", sources: "" },
      notes: ""
    };
  }

  const TITLE_META = {
    A: { name: "A · 最稳合规版", tip: "处罚期 / 医疗科技题材首选；中立、可核验、无断言、无疗效承诺" },
    B: { name: "B · 反转澄清版", tip: "适合被误读或有辟谣的事件；先承认好奇再纠偏「它不是……」" },
    C: { name: "C · 平衡强钩版", tip: "账号权重恢复后使用；钩子更强但仍守底线。打假题材可在这里给「强情绪打假质疑体」，处罚期自动降级为冷静开场" },
    D: { name: "D · 数字画面版", tip: "用已核实的具体数字 / 场景制造画面感；数字、单位、阶段必须准确" }
  };

  const FACT_LEVELS = ["S1", "S2", "S3", "S4"];
  const FACT_STATUS = ["已证实", "公司或论文宣称", "预印本或临床前", "媒体推测", "未证实", "来源冲突"];
  const FACT_HANDLING = ["采用", "限定", "删除"];

  const CHECKLIST = [
    ["合规与事实", [
      "选题已判 A/B/C，B/C 已做去医疗化或明确风险告知",
      "关键事实、数字、人物身份、时间线已核查并附信源；存疑项已限定或删除",
      "标题里的期刊 / 机构简称，在正文与置顶评论里写全称、日期与 DOI / 链接（如 Science Advances 不写成 Science）",
      "无诊断 / 治疗 / 用药 / 手术 / 康复建议，无疗效承诺，无药品器械保健品推荐",
      "无广告法绝对化用语、无虚假夸大、无未证实背书；引用真实可证",
      "无造谣传谣、标题党失真、恶意蹭热点、隐私 / 肖像 / 版权问题",
      "无导流（微信 / QQ / 手机号 / 扫码 / 私信购买）、无刷量与规避审核手段",
      "医疗 / 健康内容已加「个案 / 实验阶段 / 不构成医疗建议 / 请遵医嘱」与来源"
    ]],
    ["平台与账号", [
      "话题标签中性，未在无资质情况下使用 #医疗健康 #抗癌 #神经科学 #大脑 等高危泛标签",
      "封面 / 标题无违禁断言，与正文一致",
      "未挂商品 / 小程序 / 预约（除非有对应资质与类目）",
      "已确认账号处罚状态与未读处罚；处罚期已按养号策略调整选题与发布节奏",
      "评论区预案：医疗咨询统一引导正规就医，不做诊疗回复"
    ]],
    ["表达与数据", [
      "标题 4 档已给并标注风险；4P 结构、字数、[圈] / [红线] 标签符合规范",
      "已运行合规扫描并处理命中项（扫描仅辅助）",
      "发布文案、封面、置顶评论、信源清单齐备"
    ]]
  ];

  /* ---------------------------------------------------------------------
     渲染：事实核查表 / 标题四档 / 4P / 清单
     --------------------------------------------------------------------- */
  function renderFacts() {
    const body = $("cwFactBody");
    const rows = store.deliv.facts || [];
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--txt-dim);padding:14px;">还没有核查行。点右上角「＋ 新增一行」，或让模型先给一版草稿。</td></tr>';
      return;
    }
    body.innerHTML = rows.map((r, i) => `
      <tr data-fidx="${i}">
        <td><textarea class="ta" rows="2" data-f="fact">${esc(r.fact)}</textarea></td>
        <td><textarea class="ta" rows="2" data-f="source">${esc(r.source)}</textarea></td>
        <td><select class="sel" data-f="level">${FACT_LEVELS.map((v) => `<option value="${v}" ${r.level === v ? "selected" : ""}>${v}</option>`).join("")}</select></td>
        <td><select class="sel" data-f="status">${FACT_STATUS.map((v) => `<option value="${v}" ${r.status === v ? "selected" : ""}>${v}</option>`).join("")}</select></td>
        <td><select class="sel" data-f="handling">${FACT_HANDLING.map((v) => `<option value="${v}" ${r.handling === v ? "selected" : ""}>${v}</option>`).join("")}</select></td>
        <td><button type="button" class="btn btn-xs btn-danger" data-factdel="${i}">删</button></td>
      </tr>`).join("");
  }

  function renderTitles() {
    const grid = $("cwTitleGrid");
    const t = store.deliv.titles || {};
    const notes = store.deliv.titleNotes || {};
    grid.innerHTML = ["A", "B", "C", "D"].map((k) => {
      const list = (t[k] && t[k].length) ? t[k].slice(0, 2) : [""];
      const rows = list.map((txt, i) => `
        <div class="cw-title-row">
          <input type="radio" name="cwTitlePick" value="${k}|${i}" ${store.deliv.titlePick === `${k}|${i}` ? "checked" : ""} />
          <input class="inp" data-tkey="${k}" data-tidx="${i}" value="${esc(txt)}" placeholder="15–25 字，前 12 字出钩子" />
        </div>`).join("");
      return `
        <div class="cw-title-box ${String(store.deliv.titlePick).startsWith(k + "|") ? "sel" : ""}" data-tbox="${k}">
          <div class="cw-title-hd">
            <span class="cw-title-tag">${TITLE_META[k].name}</span>
          </div>
          <div class="cw-title-tip">${TITLE_META[k].tip}</div>
          ${rows}
          <input class="inp" data-tnote="${k}" value="${esc(notes[k] || "")}" placeholder="适用场景 / 主要风险（选填）" />
        </div>`;
    }).join("");
    updateTitlePickBadge();
  }

  function updateTitlePickBadge() {
    const b = $("cwTitlePickBadge");
    const p = store.deliv.titlePick;
    b.textContent = p ? `已选 ${p.split("|")[0]} 档` : "未选";
    document.querySelectorAll("[data-tbox]").forEach((el) => {
      el.classList.toggle("sel", String(store.deliv.titlePick).startsWith(el.dataset.tbox + "|"));
    });
  }

  function pickedTitle() {
    const p = store.deliv.titlePick;
    if (!p) return "";
    const [k, i] = p.split("|");
    return (store.deliv.titles[k] && store.deliv.titles[k][Number(i)]) || "";
  }

  /** 把「钩子 / 信源 / 设问」三行标题拆成 headline1/2/3（工坊原生支持三行大字叠在封面上） */
  function splitTitleLines(t) {
    const parts = String(t || "").split(/\s*\/\s*/).map((x) => x.trim()).filter(Boolean);
    return { h1: parts[0] || "", h2: parts[1] || "", h3: parts[2] || "" };
  }

  function renderPScript() {
    const box = $("cwPScript");
    const ps = store.deliv.ps || [];
    const blocks = ps.map((p, i) => {
      const n = plainLen(p.body);
      const cls = n === 0 ? "" : (n >= 70 && n <= 95) ? "ok" : "bad";
      return `
        <div class="cw-p" data-pidx="${i}">
          <div class="cw-p-hd">
            <span class="cw-p-num">P${i + 1}${i === 0 ? " · 最强钩子" : (i === ps.length - 1 && ps.length > 1 ? " · 开放互动" : "")}</span>
            <div class="flex-row">
              <span class="cw-count ${cls}" data-role="count">${n} 字${n ? (n < 70 ? "（偏短）" : n > 95 ? "（偏长）" : "") : ""}</span>
              <button type="button" class="cw-mark-btn gold" data-mark="圈">＋[圈]</button>
              <button type="button" class="cw-mark-btn" data-mark="红线">＋[红线]</button>
              <button type="button" class="btn btn-xs btn-danger" data-pdel="${i}">删除</button>
            </div>
          </div>
          <div class="field">
            <div class="field-lbl"><span>问句钩子（≤20 字）</span><strong data-role="hookcount">${Array.from(String(p.hook || "")).length} 字</strong></div>
            <input class="inp" data-role="hook" value="${esc(p.hook)}" placeholder="如：你以为装脑机接口只能开颅？" />
          </div>
          <div class="field">
            <div class="field-lbl"><span>正文（70–95 字，只讲一个信息点）</span></div>
            <textarea class="ta" rows="3" data-role="body" placeholder="支持 [圈]重点词[/圈] 与 [红线]核心结论[/红线]">${esc(p.body)}</textarea>
          </div>
          <div class="field">
            <div class="field-lbl"><span>画面提示</span></div>
            <input class="inp" data-role="visual" value="${esc(p.visual)}" placeholder="如：伪 UI 数据卡 / 机构+人物 / 时间线（画面文字同样受合规约束）" />
          </div>
        </div>`;
    }).join("");
    const addBtn = ps.length < 4
      ? '<button type="button" class="btn btn-sm" id="cwAddP">＋ 新增一 P（最多 4P）</button>'
      : '<span class="cw-count">已达 4P 上限</span>';
    box.innerHTML = blocks + `<div class="flex-row">${addBtn}</div>`;
  }

  function renderChecklist() {
    const box = $("cwChecklist");
    const saved = lsJson("pipeline_checklist_v1", {});
    let html = "";
    CHECKLIST.forEach(([grp, items], gi) => {
      html += `<div class="cw-check-grp">${esc(grp)}</div>`;
      items.forEach((txt, ii) => {
        const key = `${gi}-${ii}`;
        const on = Boolean(saved[key]);
        html += `<label class="cw-check ${on ? "done" : ""}"><input type="checkbox" data-ck="${key}" ${on ? "checked" : ""} /><span>${esc(txt)}</span></label>`;
      });
    });
    box.innerHTML = html;
  }

  function renderTier() {
    const t = store.deliv.tier;
    document.querySelectorAll(".cw-tier-btn").forEach((b) => {
      b.classList.toggle("is-on", b.dataset.tier === t);
    });
    const badge = $("cwTierBadge");
    badge.textContent = t ? `${t} 级` : "未分级";
    badge.className = "badge" + (t === "A" ? " pine" : "");
    $("cwTierReason").value = store.deliv.tierReason || "";
    $("cwTierRisks").value = store.deliv.tierRisks || "";
  }

  function renderPub() {
    const p = store.deliv.pub || {};
    $("cwPubCaption").value = p.caption || "";
    $("cwPubCover").value = p.cover || "";
    $("cwPubTags").value = p.tags || "";
    $("cwPubPinned").value = p.pinned || "";
    $("cwPubSources").value = p.sources || "";
    $("cwVoice").value = store.deliv.voice || "";
    $("cwComplianceNotes").value = store.deliv.notes || "";
    updateCoverCount();
  }

  function updateCoverCount() {
    const n = Array.from(String($("cwPubCover").value || "").replace(/\s+/g, "")).length;
    const el = $("cwCoverCount");
    el.textContent = `${n} 字`;
    el.style.color = n === 0 ? "" : (n <= 12 ? "#8de3d6" : "#fca5a5");
  }

  function renderAll() {
    renderTier();
    renderFacts();
    renderTitles();
    renderPScript();
    renderPub();
    $("cwVoiceBox").hidden = store.form !== "voice";
    $("cwFormBadge").textContent = store.form === "4p" ? "图文 4P" : store.form === "voice" ? "口播短视频" : "仅标题文案";
  }

  /* ---------------------------------------------------------------------
     从 DOM 读回交付物
     --------------------------------------------------------------------- */
  function readDeliv() {
    const d = store.deliv;
    d.tierReason = $("cwTierReason").value;
    d.tierRisks = $("cwTierRisks").value;

    const facts = [];
    document.querySelectorAll("#cwFactBody tr[data-fidx]").forEach((tr) => {
      const g = (k) => { const el = tr.querySelector(`[data-f="${k}"]`); return el ? el.value : ""; };
      facts.push({ fact: g("fact"), source: g("source"), level: g("level"), status: g("status"), handling: g("handling") });
    });
    d.facts = facts;

    ["A", "B", "C", "D"].forEach((k) => {
      const arr = [];
      document.querySelectorAll(`[data-tkey="${k}"]`).forEach((el) => arr.push(el.value));
      d.titles[k] = arr;
      const noteEl = document.querySelector(`[data-tnote="${k}"]`);
      d.titleNotes[k] = noteEl ? noteEl.value : "";
    });
    const picked = document.querySelector('input[name="cwTitlePick"]:checked');
    d.titlePick = picked ? picked.value : "";

    const ps = [];
    document.querySelectorAll("#cwPScript .cw-p").forEach((el) => {
      const g = (role) => { const n = el.querySelector(`[data-role="${role}"]`); return n ? n.value : ""; };
      const prev = (store.deliv && store.deliv.ps && store.deliv.ps[ps.length]) || {};
      ps.push({ hook: g("hook"), body: g("body"), visual: g("visual"), card: prev.card || null });
    });
    d.ps = ps;

    d.voice = $("cwVoice").value;
    d.pub = {
      caption: $("cwPubCaption").value,
      cover: $("cwPubCover").value,
      tags: $("cwPubTags").value,
      pinned: $("cwPubPinned").value,
      sources: $("cwPubSources").value
    };
    d.notes = $("cwComplianceNotes").value;
    return d;
  }

  let saveTimer = null;
  function scheduleSave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { lsSet(LS_DELIV, JSON.stringify(readDeliv())); } catch (e) {}
    }, 400);
  }

  /* ---------------------------------------------------------------------
     合规扫描（compliance_scan.py 词表的 JS 移植，仅辅助）
     --------------------------------------------------------------------- */
  const SCAN_RULES = [
    [/全网第一|全国第一|全球第一|行业第一|排名第一|第一名/gi, "广告法·绝对化", "high", "「第一」属绝对化用语，需有权威可证依据，否则删除或改为「领先 / 较早」。"],
    [/国家级|最高级|最佳|最好|最优|最强|最先进|顶级|顶尖|王牌|绝版|独一无二|史无前例/gi, "广告法·绝对化", "high", "绝对化 / 最高级用语风险高，改为可证实的客观描述。"],
    [/100%\s*(有效|成功|治愈|见效|满意)|百分百(有效|成功|治愈|见效)/gi, "广告法·绝对化/疗效", "high", "不得作 100% 效果保证；删除或改为「在部分案例中 / 据研究」。"],
    [/根治|治愈|痊愈|包治|药到病除|永不复发|彻底治好|一针见效|立竿见影/gi, "医疗·疗效承诺", "high", "无医疗资质不得承诺治愈 / 根治；改为科研进展或「个体差异，需遵医嘱」。"],
    [/治愈率|有效率|显效率|成功率达\s*\d|无副作用|无毒副作用|替代药物|不用吃药|不用手术|免手术/gi, "医疗·疗效/安全断言", "high", "疗效与安全性断言、替代治疗表述高危，删除或加「研究阶段 / 需医生评估」。"],
    [/特效药|神药|包治百病|抗癌神药|防癌|抗癌(?!研究|科研|实验|进展|药物研发)/gi, "医疗·药品/抗癌承诺", "high", "不得推荐药品或宣称抗癌功效；无资质账号尤其高危。"],
    [/无效退款|包赔|不满意全额退|稳赚不赔|保本保息|躺赚|暴富|日赚\s*\d|月入过万|零风险/gi, "虚假承诺/收益", "high", "虚假承诺、保本保收益、诱导性表述违规，删除。"],
    [/加微信|加我微信|微信号|vx|v信|威信|扣扣|QQ群?|扫码(加|联系|咨询)|私信我|私我|点击下方链接|下单链接|代购/gi, "导流/私下交易", "high", "处罚期与无资质账号避免站外导流、私信交易与购买引导。"],
    [/1[3-9]\d{9}/g, "导流·手机号", "high", "疑似手机号，避免在公开文案中泄露或用于导流。"],
    [/[A-Za-z0-9_\-]{6,}@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g, "导流·邮箱", "review", "出现邮箱，确认是否为必要的公开联系方式。"],
    [/疫苗|mRNA|细胞疗法|基因治疗|脑机接口|植入|手术|化疗|放疗|靶向药|处方|剂量|用药|诊断|治疗方案|医疗器械|保健品|特医食品/gi, "医疗题材·需人工确认", "review", "出现医疗 / 器械 / 药品题材词：确认是否为中立科技资讯（L1），若含诊疗建议、疗效或购买引导则需去医疗化或资质。"],
    [/意识|自我意识|觉醒|读心|替代大脑|活脑细胞当\s*CPU|自主学习/gi, "夸张/辟谣敏感表述", "review", "「意识觉醒 / 替代大脑 / 活脑细胞当 CPU」等多为夸张或被辟谣表述，需还原技术本质并加阶段限定。"],
    [/最(近|新|快|多|少|大|小|高|低|早|晚|热门|受关注)/gi, "绝对化·需人工判断", "review", "「最 + 形容词」可能是正常语境（最近 / 最新），人工确认是否构成绝对化宣传。"],
    [/造假|骗局|骗人|智商税|诈骗|忽悠|割韭菜/gi, "打假体·定性风险", "high", "强情绪质疑体只能用来提出疑问，不能在无铁证时下「造假 / 骗局 / 骗人 / 智商税」定性；改成二元设问并给出可核信源。"],
    [/震惊.{0,24}(致癌|致命|死亡|绝症|恐慌|要命)|炸锅.{0,24}(致癌|致命|死亡|绝症)/gi, "强情绪体·恐慌风险", "high", "「震惊 / 炸锅」不能与未经证实的健康恐慌内容搭配；换成冷静开场并核对原文。"]
  ];

  function scanText(text) {
    const findings = [];
    const lines = String(text || "").split("\n");
    lines.forEach((line, li) => {
      SCAN_RULES.forEach(([re, category, level, advice]) => {
        re.lastIndex = 0;
        let m;
        let guard = 0;
        while ((m = re.exec(line)) !== null && guard++ < 200) {
          findings.push({
            line: li + 1,
            category, level,
            match: m[0],
            advice,
            context: line.trim().slice(0, 120)
          });
          if (m[0] === "") re.lastIndex++;
        }
      });
    });
    return findings;
  }

  /** 只扫会被发布出去的部分；信源清单是申诉举证材料，不发布，故不扫 */
  function collectScanText() {
    const d = readDeliv();
    const parts = [];
    ["A", "B", "C", "D"].forEach((k) => {
      (d.titles[k] || []).forEach((t, i) => { if (t.trim()) parts.push(`【标题${k}${i + 1}】${t}`); });
    });
    (d.ps || []).forEach((p, i) => {
      if (p.hook) parts.push(`【P${i + 1} 钩子】${p.hook}`);
      if (p.body) parts.push(`【P${i + 1} 正文】${stripMarkup(p.body)}`);
      if (p.visual) parts.push(`【P${i + 1} 画面提示】${p.visual}`);
    });
    if (d.voice) parts.push(`【口播稿】${d.voice}`);
    if (d.pub.caption) parts.push(`【发布文案】${d.pub.caption}`);
    if (d.pub.cover) parts.push(`【封面大字】${d.pub.cover}`);
    if (d.pub.tags) parts.push(`【话题】${d.pub.tags}`);
    if (d.pub.pinned) parts.push(`【置顶评论】${d.pub.pinned}`);
    return parts.join("\n");
  }

  function runScan() {
    const text = collectScanText();
    const findings = scanText(text);
    const grouped = new Map();
    findings.forEach((f) => {
      const key = `${f.level}|${f.category}|${f.match}`;
      if (!grouped.has(key)) grouped.set(key, { ...f, count: 0, contexts: [] });
      const g = grouped.get(key);
      g.count++;
      if (g.contexts.length < 2 && !g.contexts.includes(f.context)) g.contexts.push(f.context);
    });
    const list = [...grouped.values()].sort((a, b) => (a.level === b.level ? b.count - a.count : (a.level === "high" ? -1 : 1)));
    const high = list.filter((x) => x.level === "high").length;
    const review = list.filter((x) => x.level === "review").length;

    const sum = $("cwScanSummary");
    sum.className = "cw-note" + (high ? " warn" : "");
    sum.innerHTML = high
      ? `⛔ <strong>高危 ${high} 项</strong>、待人工确认 ${review} 项。高危项建议必改后再发布。`
      : `✅ 未命中高危词，待人工确认 ${review} 项。词表仅辅助，仍需对照平台最新规则人工复核。`;

    $("cwScanHits").innerHTML = list.map((f) => `
      <div class="cw-hit ${f.level}">
        <b>${f.level === "high" ? "【高危】" : "【待确认】"}</b> [${esc(f.category)}] 命中「${esc(f.match)}」${f.count > 1 ? ` × ${f.count}` : ""}<br />
        建议：${esc(f.advice)}
        ${f.contexts.map((c) => `<div class="ctx">原文：${esc(c)}</div>`).join("")}
      </div>`).join("");

    return { high, review, total: findings.length };
  }

  /* ---------------------------------------------------------------------
     生成：本地骨架（无 Key 可用）
     --------------------------------------------------------------------- */
  function buildLocalSkeleton() {
    const t = ($("cwTitle").value || "").trim() || "（未填标题）";
    const s = ($("cwSummary").value || "").trim();
    const src = ($("cwSource").value || "待补信源").trim();
    const date = ($("cwDate").value || "待补日期").trim();
    const url = ($("cwUrl").value || "").trim();
    const short = Array.from(t).slice(0, 12).join("");

    return {
      tier: "B",
      tierReason: "含医疗 / 生命科学敏感元素，需去医疗化并加信源与免责（本地骨架默认 B，请自行判断）",
      tierRisks: [
        "无医疗资质：不得出现诊疗建议与疗效承诺",
        "数字、人物身份、时间线需核对一手原文",
        "预印本 / 临床前阶段不得写成已实现"
      ].join("\n"),
      facts: [
        { fact: "事件真实性", source: `${src}（${date}）${url}`, level: "S2", status: "未证实", handling: "限定" },
        { fact: "关键数字与单位", source: "待补", level: "S3", status: "未证实", handling: "限定" },
        { fact: "研究 / 产品阶段", source: "待补", level: "S3", status: "未证实", handling: "限定" },
        { fact: "人物身份与职务", source: "待补", level: "S3", status: "未证实", handling: "限定" }
      ],
      titles: {
        // 三行大字：钩子 / 信源或事件 / 设问或落点（对齐技能 §2.2 四档 + 参考片版式）
        A: [`${short}是真的吗？ / ${src}的报道说了什么 / 先看一手信源`],
        B: [`${short}？ / 科学家澄清：它不是${short.slice(0, 4)} / 到底被误读了什么`],
        C: [store.tone === "outrage" && store.topic === "debunk"
          ? `震惊，${short}？ / ${src}上的这篇研究报告 / 是科研还是浮夸`
          : `${short}？ / ${src}这篇研究说了什么 / 是真突破还是噱头`],
        D: [`${short} / 3 个关键数字 / 一图看懂`]
      },
      titleNotes: {
        A: "处罚期 / 医疗科技题材首选",
        B: "被误读或有辟谣时用",
        C: store.tone === "outrage" && store.topic === "debunk" ? "强情绪打假质疑体：开场词 + 反常识疑问 + 真实信源 + 二元设问；正文逐条对账" : "账号权重恢复后用",
        D: "数字必须已核实"
      },
      titlePick: "A|0",
      ps: [
        { hook: `${short}？先看原文怎么说`, body: `[圈]${t}[/圈]——${s ? s.slice(0, 56) : "（在此补事件一句话定位）"}。目前公开信息有限，${src} 于 ${date} 报道，细节以一手原文为准。`, visual: "主视觉：标题大字 + 信源小字" },
        { hook: "它到底是怎么做到的？", body: "（在此补核心机制与关键数据；数字须能在原文找到，找不到就写“据报道 / 公司称”。）", visual: "原理示意卡，标注“示意图，非真实数据”" },
        { hook: "那它现在到哪一步了？", body: "（在此补研究阶段与局限：临床前 / 预印本 / 人体临床 / 已获批，并写明尚未经同行评审的部分。）", visual: "阶段时间线标签" },
        { hook: "你觉得这项技术靠谱吗？", body: "（开放式收尾：给 A/B 选择题，不导流、不承诺疗效。）", visual: "A/B 选项卡 + 信源小字" }
      ],
      voice: "",
      pub: {
        caption: `${t}，先看一手报道怎么说。你怎么看？`,
        cover: short,
        tags: "#AI科技 #前沿科技 #科技资讯 #AI",
        pinned: store.tone === "outrage" && store.topic === "debunk"
          ? `先看 ${src} 的原文（${date}）：期刊全称、机构、日期与 DOI 见下方信源清单。是科研还是浮夸，看完原文再下结论。`
          : `资料来自 ${src}（${date}），目前为公开报道转述，不构成医疗建议；你觉得这类技术最先落地在哪个场景？A 科研辅助 B 其他`,
        sources: url ? `${src} ｜ ${date} ｜ ${url}` : `${src} ｜ ${date}`
      },
      notes: "本地骨架不含事实核查，请逐行补全后再发布。"
    };
  }

  /* ---------------------------------------------------------------------
     生成：大模型（复用雷达的真·SSE 流式引擎）
     --------------------------------------------------------------------- */
  const SYSTEM_PROMPT = `你是抖音「AI 生命科学 / 前沿科技」图文号的内容主编兼合规官。
账号现状以用户本次确认为准（默认：无医疗健康认证、无抖店医疗经营资质、未挂商品组件）。

【核心原则】先过合规与事实，再谈爆款；不编造、不承诺疗效、不碰极限词、不硬蹭热梗。

【硬性红线（任何输出都不可违反）】
1. 不编造事件、数据、人物对话、名人背书、信源；不确定就标注或不写。
2. 无医疗资质不输出诊断/治疗/用药/手术/康复建议，不承诺疗效，不推荐药品/器械/保健品，不引导购买或私信引流。
3. 不用广告法绝对化用语（最、第一、国家级、根治、100%、无效退款）与虚假夸大宣传。
4. 不标题党到失真；不把临床前/预印本/公司宣称写成已实现、已商用、已验证。
5. 保留 [圈]重点词[/圈] 与 [红线]核心结论[/红线] 标注语法：成对闭合，每 P 正文 1–3 处，只标真正的重点。这是用户工作流标签，禁止当残留标签删除。
6. 封面大字 ≤12 字；话题只用中性泛标签（#AI科技 #前沿科技 #科技资讯 #人工智能 #AI），无资质时避开 #医疗健康 #抗癌 #神经科学 #大脑 #生物医药。

【标题：先选模板，再填内容】
标题模板是工具箱，不是单一答案。按顺序：
① 判选题类型：打假/辟谣/标题党拆解 → 可用「强情绪打假质疑体」；科研进展/产业人物 → 疑问钩子、悬念结果、利益好奇；数字/盘点/对比 → 数字反差、对比冲突；人物/身份 → 身份代入；被误读事件 → 反转澄清。
② 判账号状态：处罚期/医疗高敏 → A 档最稳或冷静降级版；权重正常、非高敏 → 可上 C 档强钩。
③ 四档给全：A/B/C/D 每档 1–2 条，强情绪体只是 C/B 档的一种风格，不得替代其他三档，也不得把所有标题都写成震惊体。
④ 模板服务事实：不得标题党到正文无法兑现；情绪强度与选题敏感度、账号状态匹配。

七种安全公式（任选，均须真实）：
- 疑问钩子：「真用 X 造出 Y 了？」「X 到底是黑科技还是噱头？」
- 数字反差：「3.5 万美元，芯片里养 20 万个活神经元」（数字须核实）
- 身份代入：「程序员把癌症当 bug 修？」（不得暗示修好/治愈）
- 反转澄清：「3.5 万美元买台"活电脑"？科学家：它不是人脑」
- 悬念结果：「打一针就能装脑机接口？先看论文怎么说」
- 对比冲突：「开颅 vs 静脉注射，MIT 这项研究差在哪」
- 利益好奇：「AI 正在改写哪类科研？3 个最新进展」

强情绪打假质疑体（仅打假/辟谣/标题党拆解类可用）：
公式＝强情绪开场词（震惊/炸锅/离谱/别急着转/先别激动）＋反常识事件疑问（具体、口语、有画面）＋权威信源锚点（期刊/机构/论文，真实可核）＋二元对立设问（是科研还是浮夸/真突破还是标题党/能用还是概念）。
合规边界：情绪只做开场，正文必须逐条对账兑现；无实锤不得下「造假/骗局/骗人/智商税」定性（打假对象是媒体标题放大，不是否定研究本身）；信源必须真实可核；医疗红线照旧；「震惊」不得配虚假/恐慌内容；处罚期或机审敏感时降级为「先别急着转/查完原文」冷静开场，结构不变。
纯科研进展、产业人物、教程盘点等没有打假对象的选题，不要硬套震惊体。

【标题写成三行大字（关键）】
每条标题用 " / " 分成 3 行，每行独立成句、前 12 字出钩子，叠在竖屏封面上一眼可读：
第 1 行＝钩子（强情绪开场词或疑问/数字反差，≤14 字）；第 2 行＝信源锚点或具体事件（≤14 字）；第 3 行＝二元设问或落点（≤14 字）。
真实范例（用户定稿）：「震惊，染发就连接脑机接口？ / Science上的这篇研究报告 / 是科研还是浮夸？」
A 档最稳版也要三行，但用中立口吻（如「染发就能采集脑电信号？ / Science Advances 论文说了什么 / 这项研究到哪一步了」）。

【4P 脚本规范】
- 最多 4P，每 P 固定两段：1 个问句钩子（≤20 字，制造好奇/冲突）+ 1 段正文（约 70–95 字，只讲一个信息点，含事实+限定+来源感）。
- 另附一行画面提示（伪 UI 数据卡/机构+人物/时间线/对比表），画面文字同样受合规约束。
- 第 1P 必须是最强钩子；第 2–3P 给核心事实/原理/反转；第 4P 给边界、未来或互动。
- 最后 1P 用开放式选择题收尾（A/B 或 A/B/C，选项互斥、低门槛），不做行动号召式导流。
- 口语化、可朗读，不用书面腔；一段只表达一个意思，避免长句堆叠。
- 医疗/生命科学题材：用「研究/实验/公司称/目前阶段」限定；结尾加「个案/实验阶段，不构成医疗建议」。

【开头钩子库（第 1P / 前 3 秒必须从这里选公式）】
反常识：「你以为装脑机接口只能开颅？」｜数字冲击：「3.5 万美元、20 万个活神经元」（须核实）｜身份冲突：「一个程序员，把癌症当成系统 Bug 来修」｜悬念提问：「把人类活脑细胞养在电脑里，它会有意识吗？」｜利益相关：「AI 做科研，最先被改写的可能是这 3 个环节」｜辟谣切入：「"活脑细胞当 CPU"是真的吗？先看原始论文」｜强情绪打假开场：「震惊，染发就能连脑机接口？Science 这篇研究，是科研还是浮夸」。
钩子必须与正文一致，禁止「标题说治愈、正文讲实验」的错位。

【本账号反面案例（必须避开）】
- 标题温吞中立 / 带货种草腔：如「eHAIR 染发脑机的真实进展」这类平铺科普标题，用户明确反馈「不够对味、营销味重」。
- 开头无钩子：前 3 秒是密集正文而非大字冲突；第一帧就要出疑问/数字。
- 一 P 堆多段、长句堆叠：正文必须口语化、一段一个意思。
- 身份混乱：人物职务必须按信源统一。
- 未证实数据：保留无权威来源或口径错误的数字；数据加限定或删除。
- 封面信息爆炸：封面只留一个大字钩子。

【信源写法】
标题里可口语化简称（如「Science 这篇研究」），但正文与置顶评论必须写全期刊名、机构、日期、DOI/链接；Science Advances 不可只写 Science。

你无法联网检索。凡是没有把握核实的信息，状态一律标「未证实」，处理方式给「限定」或「删除」，绝不编造信源。
只输出一个合法 JSON 对象，不要任何解释文字、不要 Markdown 代码块。`;

  const USER_SCHEMA = `{
  "tier": "A 或 B 或 C",
  "tierReason": "一句话理由",
  "tierRisks": ["主要风险点，2-4 条"],
  "facts": [{"fact":"关键事实","source":"来源（机构/标题/日期/URL），查不到就写“待补”","level":"S1|S2|S3|S4","status":"已证实|公司或论文宣称|预印本或临床前|媒体推测|未证实|来源冲突","handling":"采用|限定|删除"}],
  "titles": {"A":["1-2 条，每条用 / 分成三行大字"],"B":["同上"],"C":["同上"],"D":["同上"]},
  "titleNotes": {"A":"适用场景与风险","B":"","C":"","D":""},
  "titlePick": "A|0 这种格式，推荐一条",
  "ps": [{"hook":"问句钩子","body":"正文，含 [圈]…[/圈] 与 [红线]…[/红线]","visual":"画面提示","card":"深色数据卡内容（见下方「每幕数据卡」说明）"}],
  "voice": "口播稿（仅口播形态需要，15-30 秒，每句 ≤15 字）",
  "pub": {"caption":"发布文案 1-3 句","cover":"封面大字 ≤12 字","tags":"#AI科技 #前沿科技 …","pinned":"置顶评论","sources":"信源清单，每行一条"},
  "notes": ["合规提醒 / 待用户确认项"]
}`;

  function buildUserPrompt() {
    const form = store.form === "4p" ? "图文 4P" : store.form === "voice" ? "口播短视频" : "仅标题文案";
    const toneNames = { safe: "最稳合规", hook: "强钩爆款", debunk: "反转澄清", outrage: "强情绪打假质疑体（仅打假题材）" };
    const tone = toneNames[store.tone] || "最稳合规";
    const topicNames = { research: "科研进展 / 论文解读", industry: "产业人物 / 公司动态", debunk: "打假辟谣 / 标题党拆解", data: "数据盘点 / 榜单", policy: "政策监管 / 医保", other: "其他" };
    const punished = $("cwPunish").value === "yes" || $("cwUnread").value === "yes" || $("cwLimited").value === "yes";
    return `【选题】
标题：${$("cwTitle").value || "（未填）"}
日期：${$("cwDate").value || "（未填）"} ｜ 信源：${$("cwSource").value || "（未填）"}
原文链接：${$("cwUrl").value || "（未填）"}
事实摘要 / 爆料原文：
${$("cwSummary").value || "（未填）"}
补充线索：${$("cwHints").value || "（无）"}

【本次任务参数】
发布形态：${form}
选题类型：${topicNames[store.topic] || "其他"}（先判类型，再选标题模板；强情绪体只用于打假辟谣）
风格偏好：${tone}${store.tone === "outrage" ? (store.topic !== "debunk" ? "（注意：当前选题不是打假类，请改用疑问钩子 / 数字反差等常规模板，不要硬套强情绪体）" : (punished ? "（账号在处罚期 / 机审敏感：降级为「先别急着转 / 查完原文」的冷静开场，保留二元设问与信源锚点）" : "（开场词 + 反常识疑问 + 真实信源锚点 + 二元对立设问；正文逐条对账，不下无证据的定性）")) : ""}
账号状态：${acctText()}
${store.angle ? `选定切入角度：${store.angle}\n（标题与 4P 必须围绕这个角度写，不要另起角度）\n` : ""}

【输出 JSON 结构（字段名必须完全一致）】
${USER_SCHEMA}

要求：
- facts 至少 3 行，覆盖事件真实性、时间线、数字与单位、人物身份、研究阶段、因果与疗效里最关键的项。
- 4P 正文里的数字只能来自上面的事实摘要或补充线索；没有就写「据报道 / 公司称」，绝不凭空造数。
- 画面提示里如引用数字，注明「示意图，非真实数据」。
- 若形态是「仅标题文案」，ps 只给 1 条最核心的即可。
- 标题里出现的期刊 / 机构简称，正文和 pub.sources / pub.pinned 里必须补全称、日期与 DOI / 链接；pub.sources 每行一条。
- 【标题必须三行】每条标题用 " / " 分成三行（第 1 行钩子 / 第 2 行信源或事件 / 第 3 行设问或落点），每行 ≤14 字。不要写成一句长话。
- 【P1 必须用钩子库公式】第 1P 的 hook 要么是强情绪打假开场、要么是反常识/数字冲击/身份冲突/悬念提问之一，不要写成「这件事到底发生了什么？」这种温吞问句。
- 【禁止温吞科普腔】正文开头不要「根据论文显示」「研究表明」这类铺垫，第一句就是冲突或数字。

【每幕数据卡（关键：视频工坊会把它渲成深色科研面板，卡片质量决定成片质量）】
每个 P 都要给 card 对象，它是这一幕中间那块深色面板的全部内容，必须是**短词 + 数字**，不是句子：
- "type"：面板类型，五选一 —— "metric"（大数字+结论+侧栏数据）/ "compare"（左右两组对照）/ "flow"（时间线流程）/ "table"（数据表）/ "chart"（折线+柱形）。
- "kicker"：面板顶部小标题（≤16 字，如「术后存活记录」「两组对照」）。
- "source"：信源短标注（≤24 字，如「Nature, 2026-11」「Science Advances」），不是画面描述。
- metric 专用："value"（数字，纯数字或带单位如 "4" / "7"）、"unit"（单位，如 "个月" / "天" / "%"）、"label"（一句结论 ≤36 字）、"rows"（侧栏 2–3 条，格式「名称:数值」，名称 ≤6 字，如 ["样本:3人","阶段:动物实验"]）。
- compare 专用："leftTitle"/"leftValue"/"rightTitle"/"rightValue"（名称 ≤6 字，数值 ≤10 字，如 "leftTitle":"此前","leftValue":"存活7天","rightTitle":"现在","rightValue":"存活4个月"）。
- flow 专用："steps"（2–4 步，每步「名称:说明」，名称 ≤6 字，如 ["脑死亡受体:观察7天","首例患者:存活4个月","临床试验:FDA已批准"]）。
- table 专用："headers"（2–3 列，如 ["项目","数值","阶段"]）、"rows"（3–4 行，每行用 | 分隔，如 ["样本量|3人|动物实验","随访|4个月|临床阶段"]）。
- chart 专用："values"（折线 4–7 个 0–100 的数）、"bars"（柱形 2–4 个 0–100 的数）、"label"（一句结论 ≤36 字）。
- 通用图形字段（每个 card 都要给）："stamp"（印章标签，≤8 字，如「未获批」「概念验证」「动物实验」「临床阶段」，没有就留空字符串）、"disclaimer"（底部声明条，固定写「本文为科技前沿资讯科普，不构成医疗建议」）。
数字必须来自事实摘要或补充线索；编不出来的就换 type（没有数字就用 table 或 flow），不要留空字段。`;
  }

  function extractJsonObject(raw) {
    const cleaned = String(raw || "").replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
    const s = cleaned.indexOf("{");
    const e = cleaned.lastIndexOf("}");
    if (s === -1 || e <= s) throw new Error("模型输出里没有找到 JSON 对象，请重试或换指令遵循更强的模型。");
    return JSON.parse(cleaned.slice(s, e + 1));
  }

  function applyModelResult(o) {
    const d = emptyDeliv();
    d.tier = ["A", "B", "C"].includes(o.tier) ? o.tier : "";
    d.tierReason = o.tierReason || "";
    d.tierRisks = Array.isArray(o.tierRisks) ? o.tierRisks.join("\n") : (o.tierRisks || "");

    d.facts = (Array.isArray(o.facts) ? o.facts : []).map((f) => ({
      fact: f.fact || "",
      source: f.source || "",
      level: FACT_LEVELS.includes(f.level) ? f.level : "S3",
      status: FACT_STATUS.includes(f.status) ? f.status : "未证实",
      handling: FACT_HANDLING.includes(f.handling) ? f.handling : "限定"
    }));

    ["A", "B", "C", "D"].forEach((k) => {
      const v = o.titles && o.titles[k];
      d.titles[k] = Array.isArray(v) ? v.map(String) : (v ? [String(v)] : []);
      d.titleNotes[k] = (o.titleNotes && o.titleNotes[k]) || "";
    });
    d.titlePick = typeof o.titlePick === "string" ? o.titlePick : "";

    // card：模型给的结构化数据卡（深色面板的内容），没有就留空，自动动画会退回从正文抽取
    d.ps = (Array.isArray(o.ps) ? o.ps : []).slice(0, 4).map((p) => ({
      hook: p.hook || "",
      body: p.body || "",
      visual: p.visual || "",
      card: (p.card && typeof p.card === "object") ? p.card : null
    }));
    if (!d.ps.length) d.ps = [{ hook: "", body: "", visual: "", card: null }];

    d.voice = o.voice || "";
    const pub = o.pub || {};
    d.pub = {
      caption: pub.caption || "",
      cover: pub.cover || "",
      tags: pub.tags || "",
      pinned: pub.pinned || "",
      sources: Array.isArray(pub.sources) ? pub.sources.join("\n") : (pub.sources || "")
    };
    d.notes = Array.isArray(o.notes) ? o.notes.join("\n") : (o.notes || "");

    store.deliv = d;
    renderAll();
    scheduleSave();
  }

  function setStatus(html, cls) {
    const el = $("cwStatus");
    el.hidden = false;
    el.className = "cw-status" + (cls ? " " + cls : "");
    el.innerHTML = html;
  }

  /** douyin-viral-news 技能原文：首次调模型前从服务端拉一次（只读外部数据），拼进 system 提示词 */
  let skillText = "";
  let skillLoaded = false;
  async function loadSkill() {
    if (skillLoaded) return;
    skillLoaded = true;
    try {
      const r = await fetch("/api/skill");
      const j = await r.json();
      if (j && j.ok && j.text) skillText = j.text;
    } catch (e) { /* 服务端没起或读不到：退回内置规则 */ }
  }

  /** 调模型产出全套交付物（返回解析后的对象）；文案工坊按钮与一键出片共用 */
  let llmAbort = null;          // 当前这次生成的取消器（点「取消」时 abort）
  async function callLlmDeliverables(onProgress) {
    await loadSkill();
    // 技能原文优先：模型照账号偏好与公式写，而不是只凭内置摘要
    const sys = skillText
      ? `${SYSTEM_PROMPT}\n\n【以下是你所属账号的技能原文（douyin-viral-news），与上面的规则冲突时以原文为准】${skillText}`
      : SYSTEM_PROMPT;

    // 底层的 streamChat 只有「空闲超时」（每收到一个包就重置 120s），
    // 模型慢悠悠吐字时永远不会超时 —— 这里在外面再加一道总时限和手动取消。
    const TOTAL_MS = 90000;
    const started = Date.now();
    const elapsed = () => Date.now() - started;
    let timedOut = false;
    const ac = new AbortController();
    llmAbort = ac;
    const timer = setTimeout(() => { timedOut = true; ac.abort(); }, TOTAL_MS);

    const res = await Promise.race([
      window.RadarBridge.streamChat(
        [
          { role: "system", content: sys },
          { role: "user", content: buildUserPrompt() }
        ],
        {
          maxTokens: 4096,
          temperature: 0.45,
          timeoutMs: 120000,
          onReasoning: (n, ms) => { if (onProgress) onProgress("reasoning", n, ms, elapsed()); },
          onToken: (partial, ms) => { if (onProgress) onProgress("token", partial, ms, elapsed()); }
        }
      ),
      // 外层取消/总时限：底层那次的请求不会真的断开，但这里先返回，界面不再卡着
      new Promise((_, reject) => {
        ac.signal.addEventListener("abort", () => {
          reject(new Error(timedOut
            ? `生成超过 ${Math.round(TOTAL_MS / 1000)} 秒仍没完成，已自动中止。模型可能太慢或网络不稳，点「重试」再试一次。`
            : "已取消生成"));
        });
      })
    ]).finally(() => { clearTimeout(timer); if (llmAbort === ac) llmAbort = null; });

    return { obj: extractJsonObject(res.content), ms: res.ms, ttftMs: res.ttftMs };
  }

  async function genWithLlm() {
    if (store.busy) return;
    if (!window.RadarBridge || !window.RadarBridge.hasLlm()) {
      toast("还没配置大模型，点右上角「⚙️ 大模型」填 API Key", "err");
      if (window.RadarBridge) window.RadarBridge.openLlmModal();
      return;
    }
    if (!$("cwTitle").value.trim() && !$("cwSummary").value.trim()) {
      toast("先填标题或粘贴事实摘要，模型不会替你编事实", "err");
      return;
    }

    store.busy = true;
    const btn = $("cwGen");
    const cancel = $("cwCancel");
    btn.disabled = true;
    btn.textContent = "⏳ 生成中...";
    if (cancel) cancel.hidden = false;
    setStatus("⏳ 正在按技能 7 步流程生成全套交付物（选题分级 → 事实核查 → 四档标题 → 4P → 发布配套）…", "run");

    try {
      let first = false;
      // 取消 / 超时后，底层那次请求的回调还会晚到几秒；runId 对不上就丢弃，别把「已取消」覆盖掉
      const runId = (genWithLlm.runId = (genWithLlm.runId || 0) + 1);
      const { obj, ms, ttftMs } = await callLlmDeliverables((kind, a, b, usedMs) => {
        if (genWithLlm.runId !== runId || !store.busy) return;
        // 进度里带上已用时间：卡住时用户能看出「还在跑」还是「停住了」
        const used = ((usedMs || 0) / 1000).toFixed(0);
        if (kind === "reasoning") {
          if (!first) setStatus(`🧠 已接通（首包 ${b}ms）· 思考中（${a} 字 · 已用 ${used}s）…`, "run");
        } else {
          first = true;
          const tail = String(a).slice(-160).replace(/</g, "&lt;");
          setStatus(`⚡ 流式输出中（首字 ${b}ms · 已 ${String(a).length} 字 · 已用 ${used}s）…\n${tail}`, "run");
        }
      });

      applyModelResult(obj);
      const scan = runScan();
      setStatus(`✅ <strong>全套交付物已生成</strong>（首字 ${ttftMs}ms · 总耗时 ${(ms / 1000).toFixed(1)}s）。合规扫描：高危 ${scan.high} 项、待确认 ${scan.review} 项。<strong>事实核查表请自己联网复核后再发布。</strong>`);
      toast("交付物已生成，请先看选题分级与核查表", "ok");
    } catch (err) {
      const cancelled = /已取消/.test(err.message || "");
      setStatus(cancelled
        ? "⏹ 已取消生成。什么都没改，可以调完提示词再点一次。"
        : `❌ <strong>生成失败</strong>：${esc(err.message)}`, cancelled ? "" : "err");
      toast(cancelled ? "已取消" : "生成失败，见上方报错", cancelled ? "info" : "err");
    } finally {
      store.busy = false;
      btn.disabled = false;
      btn.textContent = "🧠 用大模型生成全套交付物";
      if (cancel) cancel.hidden = true;
    }
  }

  function genLocal() {
    applyModelResult(buildLocalSkeleton());
    setStatus("📝 已按技能模板搭好骨架（未调用模型）。请逐行补全事实核查表与 4P 正文。");
    toast("本地骨架已生成", "ok");
  }

  /* ---------------------------------------------------------------------
     复制全部 / 灌入视频工坊
     --------------------------------------------------------------------- */
  function buildPlainDeliverable() {
    const d = readDeliv();
    const it = store.item || {};
    const L = [];
    L.push(`# ${$("cwTitle").value || "（未命名选题）"}`);
    L.push(`> ${$("cwDate").value || ""} ｜ ${$("cwSource").value || ""} ｜ ${$("cwUrl").value || ""}`);
    L.push("");
    L.push(`## 1. 选题结论：${d.tier || "未分级"} 级`);
    L.push(d.tierReason || "");
    if (d.tierRisks) L.push("风险点：\n" + d.tierRisks);
    L.push("");
    L.push("## 2. 事实核查表");
    L.push("| 关键事实 | 来源 | 级别 | 状态 | 处理 |");
    L.push("|---|---|---|---|---|");
    d.facts.forEach((f) => L.push(`| ${f.fact} | ${f.source} | ${f.level} | ${f.status} | ${f.handling} |`));
    L.push("");
    L.push("## 3. 标题四档");
    ["A", "B", "C", "D"].forEach((k) => {
      L.push(`- ${TITLE_META[k].name}：${(d.titles[k] || []).filter(Boolean).join(" ／ ") || "（空）"}`);
      if (d.titleNotes[k]) L.push(`  - 适用：${d.titleNotes[k]}`);
    });
    if (d.titlePick) L.push(`- 选定：${pickedTitle()}`);
    L.push("");
    L.push("## 4. 4P 脚本");
    d.ps.forEach((p, i) => {
      L.push(`### P${i + 1} ${p.hook || ""}`);
      L.push(p.body || "");
      L.push(`画面：${p.visual || ""}`);
      L.push("");
    });
    if (d.voice) { L.push("## 口播稿"); L.push(d.voice); L.push(""); }
    L.push("## 5. 发布配套");
    L.push(`发布文案：${d.pub.caption || ""}`);
    L.push(`话题：${d.pub.tags || ""}`);
    L.push(`封面大字：${d.pub.cover || ""}`);
    L.push(`置顶评论：${d.pub.pinned || ""}`);
    L.push("信源清单：\n" + (d.pub.sources || ""));
    L.push("");
    L.push("## 6. 合规提醒");
    L.push(d.notes || "（无）");
    L.push("");
    L.push(`（选题来源：${it.sourceName || "手动"} ${it.date || ""}）`);
    return L.join("\n");
  }

  function pushToStudio(jump) {
    if (!window.StudioBridge) { toast("视频工坊未就绪", "err"); return; }
    const d = readDeliv();
    const ps = (d.ps || []).filter((p) => (p.body || "").trim() || (p.hook || "").trim());
    if (!ps.length) { toast("4P 脚本是空的，先写内容再灌入", "err"); return; }

    const headline = pickedTitle() || ($("cwTitle").value || "").trim();
    const lines = splitTitleLines(headline);
    const meta = [$("cwSource").value, $("cwDate").value].filter(Boolean).join(" · ");
    const res = window.StudioBridge.applyFourP({
      headline1: lines.h1 || headline,
      headline2: lines.h2,
      headline3: lines.h3,
      meta: meta || "AI 生命科学 · 前沿观察",
      ps
    });
    if (!res || !res.ok) { toast((res && res.msg) || "灌入失败", "err"); return; }
    toast(`已灌入 ${res.count} 幕 · 全片约 ${res.total.toFixed(1)}s`, "ok");
    if (jump) switchView("video");
  }

  /* ---------------------------------------------------------------------
     标注：在正文里给选中文字加 [圈] / [红线]
     --------------------------------------------------------------------- */
  function wrapSelection(ta, tag) {
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    if (start === end) { toast("先选中要标注的词", "info"); return; }
    const sel = ta.value.slice(start, end);
    const open = `[${tag}]`;
    const close = `[/${tag}]`;
    if (sel.startsWith(open) && sel.endsWith(close)) {
      ta.value = ta.value.slice(0, start) + sel.slice(open.length, sel.length - close.length) + ta.value.slice(end);
      ta.selectionStart = start;
      ta.selectionEnd = start + sel.length - open.length - close.length;
    } else {
      ta.value = ta.value.slice(0, start) + open + sel + close + ta.value.slice(end);
      ta.selectionStart = start;
      ta.selectionEnd = end + open.length + close.length;
    }
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  }

  /* ---------------------------------------------------------------------
     事件绑定
     --------------------------------------------------------------------- */
  function refreshKeyNote() {
    const el = $("cwKeyNote");
    if (!el) return;
    const has = window.RadarBridge && window.RadarBridge.hasLlm();
    const cfg = window.RadarBridge ? window.RadarBridge.getLlm() : { model: "" };
    el.innerHTML = has
      ? `✅ 已接入 <code>${esc(cfg.model)}</code>。生成结果仍需你人工复核事实与合规。`
      : `⚠️ 未配置大模型：点右上角「⚙️ 大模型」填 API Key，或先用「📝 本地骨架」。`;
  }

  /** 风格按钮底下的即时提示：强情绪体只在打假题材可用，处罚期自动降级 */
  function refreshToneNote() {
    const note = $("cwToneNote");
    if (!note) return;
    const punished = $("cwPunish").value === "yes" || $("cwUnread").value === "yes" || $("cwLimited").value === "yes";
    if (store.tone !== "outrage") { note.textContent = ""; note.className = "cw-tone-note"; return; }
    if (store.topic !== "debunk") {
      note.textContent = "强情绪打假体只适合打假辟谣 / 标题党拆解；当前选题不是这类，生成时会退回常规钩子。";
      note.className = "cw-tone-note warn";
      return;
    }
    note.textContent = punished
      ? "账号在处罚期 / 机审敏感：已自动降级为「先别急着转 / 查完原文」冷静开场，保留二元设问与信源锚点。"
      : "开场词 + 反常识疑问 + 真实信源锚点 + 二元设问；正文必须逐条对账，无铁证不下定性。";
    note.className = "cw-tone-note" + (punished ? " warn" : "");
  }

  function bind() {
    // 一级导航（任务大厅）与二级导航（工作区步骤）共用同一个切换逻辑
    for (const navId of ["appSteps", "wkNav"]) {
      const nav = $(navId);
      if (nav) nav.addEventListener("click", (e) => {
        const b = e.target.closest("[data-view]");
        if (b) switchView(b.dataset.view);
      });
    }
    $("appBtnLlm").addEventListener("click", () => {
      if (window.RadarBridge) window.RadarBridge.openLlmModal();
    });

    // 雷达卡片「送文案工坊」
    window.addEventListener("radar:toWorkshop", (e) => setItem(e.detail));

    // 形态 / 风格
    $("cwFormBtns").addEventListener("click", (e) => {
      const b = e.target.closest("[data-cwform]");
      if (!b) return;
      store.form = b.dataset.cwform;
      document.querySelectorAll("[data-cwform]").forEach((x) => x.classList.toggle("is-on", x === b));
      $("cwVoiceBox").hidden = store.form !== "voice";
      $("cwFormBadge").textContent = store.form === "4p" ? "图文 4P" : store.form === "voice" ? "口播短视频" : "仅标题文案";
    });
    $("cwToneBtns").addEventListener("click", (e) => {
      const b = e.target.closest("[data-cwtone]");
      if (!b) return;
      store.tone = b.dataset.cwtone;
      document.querySelectorAll("[data-cwtone]").forEach((x) => x.classList.toggle("is-on", x === b));
      refreshToneNote();
    });

    // 账号状态 / 选题类型
    [...ACCT_FIELDS, ...TOPIC_FIELDS].forEach((id) => $(id).addEventListener("change", () => {
      saveAcct();
      if (id === "cwTopic") store.topic = $(id).value;
      if (["cwTopic", "cwPunish", "cwUnread", "cwLimited"].includes(id)) refreshToneNote();
    }));
    refreshToneNote();

    // 选题选择
    $("cwPick").addEventListener("change", (e) => {
      const id = e.target.value;
      if (!id) return;
      const items = window.RadarBridge ? window.RadarBridge.getItems() : [];
      const it = items.find((x) => x.id === id);
      if (it) setItem(it, true), toast("已带入该情报", "ok");
    });

    // 选题分级
    $("cwTierBox").addEventListener("click", (e) => {
      const b = e.target.closest("[data-tier]");
      if (!b) return;
      store.deliv.tier = b.dataset.tier;
      renderTier();
      scheduleSave();
    });

    // 事实核查表
    $("cwAddFact").addEventListener("click", () => {
      readDeliv();
      store.deliv.facts.push({ fact: "", source: "", level: "S3", status: "未证实", handling: "限定" });
      renderFacts();
      scheduleSave();
    });
    $("cwFactBody").addEventListener("click", (e) => {
      const del = e.target.closest("[data-factdel]");
      if (!del) return;
      readDeliv();
      store.deliv.facts.splice(Number(del.dataset.factdel), 1);
      renderFacts();
      scheduleSave();
    });
    $("cwFactBody").addEventListener("input", scheduleSave);

    // 标题四档
    $("cwTitleGrid").addEventListener("change", (e) => {
      if (e.target.name === "cwTitlePick") {
        store.deliv.titlePick = e.target.value;
        updateTitlePickBadge();
        scheduleSave();
      }
    });
    $("cwTitleGrid").addEventListener("input", scheduleSave);

    // 4P
    $("cwPScript").addEventListener("click", (e) => {
      const mark = e.target.closest("[data-mark]");
      if (mark) {
        const block = mark.closest(".cw-p");
        const ta = block && block.querySelector('[data-role="body"]');
        if (ta) wrapSelection(ta, mark.dataset.mark);
        return;
      }
      const del = e.target.closest("[data-pdel]");
      if (del) {
        readDeliv();
        if (store.deliv.ps.length <= 1) { toast("至少保留 1 个 P", "info"); return; }
        store.deliv.ps.splice(Number(del.dataset.pdel), 1);
        renderPScript();
        scheduleSave();
        return;
      }
      if (e.target.id === "cwAddP") {
        readDeliv();
        if (store.deliv.ps.length >= 4) { toast("最多 4P", "info"); return; }
        store.deliv.ps.push({ hook: "", body: "", visual: "" });
        renderPScript();
        scheduleSave();
      }
    });
    $("cwPScript").addEventListener("input", (e) => {
      const block = e.target.closest(".cw-p");
      if (block) {
        if (e.target.dataset.role === "body") {
          const n = plainLen(e.target.value);
          const c = block.querySelector('[data-role="count"]');
          if (c) {
            c.textContent = `${n} 字${n ? (n < 70 ? "（偏短）" : n > 95 ? "（偏长）" : "") : ""}`;
            c.className = "cw-count " + (n === 0 ? "" : (n >= 70 && n <= 95) ? "ok" : "bad");
          }
        } else if (e.target.dataset.role === "hook") {
          const hc = block.querySelector('[data-role="hookcount"]');
          if (hc) hc.textContent = `${Array.from(e.target.value).length} 字`;
        }
      }
      scheduleSave();
    });

    // 发布配套
    $("cwPubCover").addEventListener("input", () => { updateCoverCount(); scheduleSave(); });
    ["cwPubCaption", "cwPubTags", "cwPubPinned", "cwPubSources", "cwVoice", "cwComplianceNotes", "cwTierReason", "cwTierRisks"]
      .forEach((id) => $(id).addEventListener("input", scheduleSave));

    // 合规自检
    $("cwScan").addEventListener("click", () => {
      const r = runScan();
      toast(r.high ? `扫出 ${r.high} 项高危，请逐条处理` : "未命中高危词", r.high ? "err" : "ok");
    });
    $("cwChecklist").addEventListener("change", (e) => {
      const ck = e.target.closest("[data-ck]");
      if (!ck) return;
      const saved = lsJson("pipeline_checklist_v1", {});
      saved[ck.dataset.ck] = ck.checked;
      lsSet("pipeline_checklist_v1", JSON.stringify(saved));
      ck.closest(".cw-check").classList.toggle("done", ck.checked);
    });
    $("cwCopyAll").addEventListener("click", () => {
      const ok = copyText(buildPlainDeliverable());
      toast(ok ? "已复制全部交付物（Markdown）" : "复制受限，请手动复制", ok ? "ok" : "err");
    });

    // 生成
    $("cwGen").addEventListener("click", genWithLlm);
    const cwCancel = $("cwCancel");
    if (cwCancel) cwCancel.addEventListener("click", () => { if (llmAbort) llmAbort.abort(); });
    $("cwGenLocal").addEventListener("click", genLocal);

    // 灌入
    $("cwPush").addEventListener("click", () => pushToStudio(true));
    $("cwPushStay").addEventListener("click", () => pushToStudio(false));

    // 选题输入卡：任何字段改动都写回当前选题并持久化（刷新不丢）
    ["cwTitle", "cwDate", "cwSource", "cwUrl", "cwSummary", "cwHints"].forEach((id) => {
      $(id).addEventListener("input", () => {
        if (!store.item) store.item = { id: "", title: "", date: "", sourceName: "", url: "", summary: "" };
        store.item.title = $("cwTitle").value;
        store.item.date = $("cwDate").value;
        store.item.sourceName = $("cwSource").value;
        store.item.url = $("cwUrl").value;
        store.item.summary = $("cwSummary").value;
        store.item.hints = $("cwHints").value;
        // 摘要框已经并入了反差/共鸣/点评，手改后不再重复拼接
        store.item.contrastLine = "";
        store.item.memeHook = "";
        store.item.aiReason = "";
        lsSet(LS_ITEM, JSON.stringify(store.item));
        refreshChip();
      });
    });
  }

  /* =====================================================================
     一键出片（傻瓜模式）：选爆料 → 选角度 → 自动生成 → 审核台
     ===================================================================== */
  const take = { item: null, angles: [], angleIdx: -1, running: false, animAbort: null, animFailed: [] };
  const OT_ORDER = ["pick", "angle", "run", "review"];
  const OT_STEPS = [
    { k: "gen", t: "生成选题分级 / 事实核查 / 四档标题 / 4P 脚本" },
    { k: "scan", t: "合规词表扫描" },
    { k: "apply", t: "灌入视频工坊（4P → 轮播）" },
    { k: "anim", t: "生成每幕代码动画（深色仪表盘）" },
    { k: "cover", t: "生成封面" },
    { k: "done", t: "进入审核台" }
  ];

  function otSetStage(stage) {
    const idx = OT_ORDER.indexOf(stage);
    document.querySelectorAll(".ot-step").forEach((s) => {
      const i = OT_ORDER.indexOf(s.dataset.ot);
      s.classList.toggle("is-on", i === idx);
      s.classList.toggle("is-done", i < idx);
    });
    $("otStagePick").hidden = stage !== "pick";
    $("otStageAngle").hidden = stage !== "angle";
    $("otStageRun").hidden = stage !== "run";
  }

  function otRenderItems() {
    const box = $("otItemList");
    const items = window.RadarBridge ? window.RadarBridge.getItems() : [];
    const sorted = [...items].sort((a, b) => (Number(b.aiCurated) - Number(a.aiCurated)) || (b.score - a.score));
    $("otPickCount").textContent = `${items.length} 条`;
    if (!sorted.length) {
      box.innerHTML = '<div class="cw-note">雷达里还没有情报。回「爆料雷达」抓一次料，或直接在下面粘贴一条。</div>';
      return;
    }
    box.innerHTML = sorted.slice(0, 40).map((it) => {
      const tier = it.aiCurated
        ? `<span class="ot-item-tier ${it.aiTier === "S" ? "s" : ""}">${it.aiTier || "A"} 级 · ${it.score}</span>`
        : `<span class="ot-item-tier">初筛 ${it.score}</span>`;
      return `
        <button type="button" class="ot-item" data-otitem="${esc(it.id)}">
          <div class="ot-item-top">${tier}<span class="ot-item-meta">${esc(it.date || "")} · ${esc(it.sourceName || "")}</span></div>
          <div class="ot-item-title">${esc(it.titleZh || it.titleEn || "")}</div>
          <div class="ot-item-sum">${esc(it.summaryZh || it.summaryEn || "")}</div>
        </button>`;
    }).join("");
  }

  function otPickItem(item) {
    take.item = item;
    take.angles = [];
    take.angleIdx = -1;
    $("otPickedBox").innerHTML = `<strong>${esc(item.titleZh || item.titleEn || "")}</strong><br />${esc(item.sourceName || "手动选题")} · ${esc(item.date || "")}`;
    $("otAngleList").innerHTML = "";
    $("otAngleStatus").className = "cw-note";
    $("otAngleStatus").textContent = "点右上角让 AI 先给角度；不想等就直接跳过，用默认角度出片。";
    otSetStage("angle");
  }

  function otUseManual() {
    const t = $("otManualTitle").value.trim();
    const s = $("otManualSummary").value.trim();
    if (!t && !s) { toast("至少填标题或摘要", "err"); return; }
    otPickItem({
      id: "",
      titleEn: t, titleZh: t,
      summaryEn: s, summaryZh: s,
      sourceName: $("otManualSource").value.trim() || "手动选题",
      date: $("otManualDate").value.trim() || new Date().toISOString().slice(0, 10),
      url: $("otManualUrl").value.trim()
    });
  }

  async function otGenAngles() {
    if (!take.item) return;
    if (!window.RadarBridge || !window.RadarBridge.hasLlm()) {
      toast("先配置大模型", "err");
      if (window.RadarBridge) window.RadarBridge.openLlmModal();
      return;
    }
    const btn = $("otGenAngles");
    const st = $("otAngleStatus");
    btn.disabled = true;
    btn.textContent = "⏳ 生成中…";
    st.className = "cw-note";
    st.textContent = "⏳ 正在为这条爆料找 4 个差异化的切入角度…";
    try {
      const it = take.item;
      const prompt = `你是抖音「AI 生命科学 / 前沿科技」图文号主编。下面是一条待做选题，请给出 4 个差异化的切入角度。

【选题】
标题：${it.titleZh || it.titleEn}
信源：${it.sourceName}（${it.date}）
摘要：${it.summaryZh || it.summaryEn || "（无）"}

【要求】
- 每个角度要真实、可核验，不编造事实；不承诺疗效、不用绝对化用语。
- 4 个角度必须彼此不同（例如：反常识 / 数字反差 / 人物代入 / 辟谣澄清 / 产业影响）。
- 若选题是打假 / 辟谣 / 标题党拆解，可给一个「强情绪质疑」角度：强情绪开场词 + 反常识疑问 + 权威信源锚点 + 二元设问；不得下无证据的定性。
- 钩子必须是疑问句或强冲突句，≤20 字。

只输出一个合法 JSON 对象，不要任何解释：
{"angles":[{"title":"问句钩子","contrast":"一句话极致反差","audience":"目标受众","risk":"合规注意一句话"}]}`;

      const res = await window.RadarBridge.streamChat(
        [
          { role: "system", content: "你是极其挑剔的中文科技内容主编，只输出合法 JSON。" },
          { role: "user", content: prompt }
        ],
        {
          maxTokens: 2048,
          temperature: 0.6,
          timeoutMs: 90000,
          onToken: (p) => { st.textContent = `⚡ 流式输出中（已 ${String(p).length} 字）…`; }
        }
      );
      const obj = extractJsonObject(res.content);
      const list = Array.isArray(obj.angles) ? obj.angles.slice(0, 4) : [];
      if (!list.length) throw new Error("模型没给出角度");
      take.angles = list;
      st.textContent = "点一个角度就开跑；不满意可以重新生成。";
      $("otAngleList").innerHTML = list.map((a, i) => `
        <button type="button" class="ot-angle" data-otangle="${i}">
          <span class="ot-angle-n">角度 ${i + 1}</span>
          <span class="ot-angle-title">${esc(a.title || "")}</span>
          <span class="ot-angle-row"><b>反差：</b>${esc(a.contrast || "")}</span>
          <span class="ot-angle-row"><b>受众：</b>${esc(a.audience || "")}</span>
          ${a.risk ? `<span class="ot-angle-risk">⚠️ ${esc(a.risk)}</span>` : ""}
        </button>`).join("");
    } catch (e) {
      st.className = "cw-note warn";
      st.textContent = "❌ 生成角度失败：" + (e.message || e);
    } finally {
      btn.disabled = false;
      btn.textContent = "🧠 AI 生成 4 个角度";
    }
  }

  function otCoverPrompt(title, topic) {
    const subs = {
      research: "科研论文首页与实验室仪器、分子结构光效",
      industry: "人物半身像与科技产品、城市天际线",
      debunk: "期刊封面与夸张问号符号、发光的问号与数据流",
      data: "数据大屏与图表矩阵、发光曲线",
      policy: "文件与政策图标、城市与医疗建筑剪影",
      other: "生命科学实验室与神经元网络光效"
    };
    const subject = subs[store.topic] || subs.other;
    return `竖版 9:16 短视频封面海报，主题：${title}。主体是${subject}，占画面上方 60%，深蓝科技感背景带发光数据流，构图中心偏上、下方留出约三分之一空白给标题，画面中不要任何文字与字母，高细节，电影级光影，真实照片质感。`;
  }

  function otRenderRun() {
    $("otRunList").innerHTML = OT_STEPS.map((s) => `
      <div class="ot-run-item" data-otrun="${s.k}">
        <span class="ot-run-ico">·</span>
        <span class="ot-run-txt"><div>${esc(s.t)}</div><div class="ot-run-note"></div></span>
      </div>`).join("");
  }

  function otMark(k, status, note) {
    const el = document.querySelector(`[data-otrun="${k}"]`);
    if (!el) return;
    el.className = "ot-run-item " + status;
    const ico = { run: "⏳", ok: "✅", warn: "⚠️", err: "❌" }[status] || "·";
    el.querySelector(".ot-run-ico").textContent = ico;
    if (note != null) el.querySelector(".ot-run-note").textContent = note;
  }

  async function otRun() {
    if (take.running || !take.item) return;
    if (!window.RadarBridge || !window.RadarBridge.hasLlm()) {
      toast("一键出片需要大模型：点右上角「⚙️ 大模型」填 API Key", "err");
      if (window.RadarBridge) window.RadarBridge.openLlmModal();
      return;
    }

    take.running = true;
    otSetStage("run");
    otRenderRun();
    $("otRunBadge").textContent = "进行中";
    $("otRunLog").hidden = true;
    $("otRunActions").hidden = true;
    take.animFailed = [];
    const rbt = $("otRetryAnim"); if (rbt) rbt.hidden = true;
    const log = $("otRunLog");
    const setLog = (txt, cls) => {
      log.hidden = false;
      log.className = "cw-status" + (cls ? " " + cls : "");
      log.innerHTML = txt;
    };

    let step = "gen";
    try {
      // 1) 带进文案工坊，按选定角度生成全套交付物
      otMark("gen", "run", "模型生成中，通常 10–40 秒…");
      setItem(take.item, true);
      const a = take.angleIdx >= 0 ? take.angles[take.angleIdx] : null;
      store.angle = a ? `${a.title}｜反差：${a.contrast}｜受众：${a.audience}${a.risk ? "｜注意：" + a.risk : ""}` : "";
      const { obj } = await callLlmDeliverables((kind, p1, p2) => {
        if (kind === "token") setLog(`⚡ 流式输出中（首字 ${p2}ms · 已 ${String(p1).length} 字）…`, "run");
        else setLog(`🧠 已接通（首包 ${p2}ms）· 思考中（${p1} 字）…`, "run");
      });
      applyModelResult(obj);
      const d0 = store.deliv;
      otMark("gen", "ok", `已生成：${d0.tier || "未分级"} 级 · ${d0.facts.length} 行核查 · ${d0.ps.length} 个 P`);

      // 2) 合规扫描
      step = "scan";
      otMark("scan", "run");
      const scan = runScan();
      otMark("scan", scan.high ? "warn" : "ok", `高危 ${scan.high} 项 · 待确认 ${scan.review} 项`);

      // 3) 灌入视频工坊
      step = "apply";
      otMark("apply", "run");
      const d = readDeliv();
      const ps = d.ps.filter((p) => (p.body || "").trim() || (p.hook || "").trim());
      const title = pickedTitle() || ($("cwTitle").value || "").trim();
      const tl = splitTitleLines(title);
      const meta = [$("cwSource").value, $("cwDate").value].filter(Boolean).join(" · ");
      const res = window.StudioBridge.applyFourP({ headline1: tl.h1 || title, headline2: tl.h2, headline3: tl.h3, meta: meta || "AI 生命科学 · 前沿观察", ps });
      if (!res || !res.ok) throw new Error((res && res.msg) || "灌入失败");
      otMark("apply", "ok", `${res.count} 幕 · 全片约 ${res.total.toFixed(1)}s`);

      // 4) 每幕自动生成深色仪表盘代码动画（raea）
      step = "anim";
      otMark("anim", "run", "检查渲染引擎…");
      const animAbort = new AbortController();
      take.animAbort = animAbort;           // 取消按钮用
      const st = window.StudioBridge.getState();
      // 把模型给的结构化数据卡（card）按幕带上，动画优先用它而不是从正文硬抽
      const psAll = (store.deliv && store.deliv.ps) || [];
      const animSlides = st.slides.map((sl, i) => ({
        idx: i, slideId: sl.id, name: `P${i + 1}`, caption: sl.caption || "",
        card: (psAll[i] && psAll[i].card) || null
      }));
      let animOk = 0;
      const cancelBtn = $("otCancelAnim");
      if (cancelBtn) cancelBtn.hidden = false;
      try {
        const animResults = await window.RaibbitAnim.autoGenerateAll(animSlides, (done, total, label, status) => {
          otMark("anim", status || "run", `${done}/${total} · ${label}`);
        }, animAbort.signal);
        animOk = animResults.filter((r) => r.ok).length;
        const failed = animResults.filter((r) => !r.ok);
        take.animFailed = failed.map((r) => r.idx);
        otMark("anim", failed.length ? "warn" : "ok",
          failed.length ? `${animOk}/${animResults.length} 幕成功，${failed.length} 幕失败（可点「重试失败幕」）` : `${animOk}/${animResults.length} 幕动画已生成`);
      } catch (e) {
        const aborted = e && e.name === "AbortError";
        otMark("anim", "warn", aborted ? "已取消动画生成（保留内置示意图，可点「重试失败幕」补）" : "代码动画不可用：" + ((e && e.message) || "引擎未就绪") + "（保留内置示意图）");
        if (!aborted) take.animFailed = animSlides.map((s) => s.idx);
      } finally {
        const b = $("otCancelAnim");
        if (b) b.hidden = true;
      }

      // 5) 封面（生图模型）
      step = "cover";
      otMark("cover", "run", "调用生图模型…");
      const cfg = window.StudioBridge.readAgentCfg();
      if (cfg.imgBase && cfg.imgKey && cfg.imgModel) {
        // AI 封面不带字，主标题仍由正片显示，所以不要自动切「无标题双正文」
        window.StudioBridge.getState().autoDualOnCover = false;
        await window.StudioBridge.generateCover(otCoverPrompt(title, store.topic));
        const ok = Boolean(window.StudioBridge.getState().coverImg);
        otMark("cover", ok ? "ok" : "warn", ok ? "已生成并应用" : "生图没有返回图片，可在审核台上传或重试");
      } else {
        otMark("cover", "warn", "未配置生图模型（AI 标签页里填），可在审核台上传封面");
      }

      // 6) 完成：导出预设对齐参考片（1080×1920 / 60fps / 12Mbps），封面 1.8s，但不自动导出
      {
        const s = window.StudioBridge.getState();
        s.exportFps = 60;
        s.exportBitrate = 12000000;
        s.exportFormat = "mp4";
        s.coverDur = 1.8;
      }

      // 7) 完成：自动存工程（刷新不丢），再进审核台
      step = "done";
      otMark("done", "ok");
      $("otRunBadge").textContent = "完成";
      if (window.RaibbitAssets && window.RaibbitAssets.saveProject) {
        try { await window.RaibbitAssets.saveProject(true); } catch (e) { /* 存不上不阻塞 */ }
      }
      setLog("✅ 自动流程跑完，已自动保存工程，正在进入审核台…");
      switchView("video");
      window.StudioBridge.activateTab("review");
      rvSync();
      // 有失败的幕就把「重试失败幕」亮出来，不用用户自己去找哪一幕
      const rb = $("otRetryAnim");
      if (rb) rb.hidden = !(take.animFailed && take.animFailed.length);
      toast("出片流程完成，请审核标题 / 文案 / 封面", "ok");
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      otMark(step, "err", msg);
      $("otRunBadge").textContent = "出错";
      const stepName = (OT_STEPS.find((s) => s.k === step) || {}).t || "流程";
      setLog(`❌ <strong>${esc(stepName)}</strong> 失败：${esc(msg)}`, "err");
      $("otRunActions").hidden = false;
    } finally {
      take.running = false;
    }
  }

  /* ---------------------------------------------------------------------
     审核台：只暴露 标题 / 文案 / 封面 三件要微调的东西
     --------------------------------------------------------------------- */
  function parseSlideCopy(copy) {
    const s = String(copy || "");
    const m = s.match(/^\[红\]([\s\S]*?)\[\/红\]\n?([\s\S]*)$/);
    return m ? { hook: m[1].trim(), body: m[2] } : { hook: "", body: s };
  }

  function rvRenderScan() {
    const scan = runScan();
    const sum = $("rvScanSummary");
    sum.className = "cw-note" + (scan.high ? " warn" : "");
    sum.innerHTML = scan.high
      ? `⛔ <strong>高危 ${scan.high} 项</strong>、待确认 ${scan.review} 项。高危项建议改完再发。`
      : `✅ 未命中高危词，待确认 ${scan.review} 项。词表仅辅助，仍需人工复核。`;
    $("rvScanHits").innerHTML = $("cwScanHits").innerHTML;
    const d = store.deliv || emptyDeliv();
    $("rvFacts").innerHTML = (d.facts || []).length
      ? d.facts.map((f) => {
        const lv = String(f.level || "S3").toLowerCase();
        const unv = /未证实|冲突/.test(f.status || "");
        return `<div class="rv-fact">
          <span class="tag ${lv}">${esc(f.level || "S3")}</span>${unv ? '<span class="tag unverified">待核实</span>' : ""}<b>${esc(f.fact || "")}</b> — ${esc(f.source || "")}
          <br /><span style="color:var(--txt-dim)">状态：${esc(f.status || "")} ｜ 处理：${esc(f.handling || "")}</span>
        </div>`;
      }).join("")
      : '<div class="cw-note">还没有核查表。</div>';
  }

  function rvSync() {
    if (!window.StudioBridge) return;
    const st = window.StudioBridge.getState();
    const d = store.deliv || emptyDeliv();

    // 标题：四档可选 + 手动改
    const rows = [];
    ["A", "B", "C", "D"].forEach((k) => {
      (d.titles[k] || []).forEach((t, i) => { if (String(t).trim()) rows.push({ k, i, t: String(t) }); });
    });
    $("rvTitleList").innerHTML = rows.length
      ? rows.map((r) => `
          <label class="rv-title-row ${st.headline1 === r.t ? "sel" : ""}" data-rvtitle="${r.k}|${r.i}">
            <input type="radio" name="rvTitlePick" ${st.headline1 === r.t ? "checked" : ""} />
            <span class="rv-title-tag">${r.k}</span>
            <span>${esc(r.t)}</span>
          </label>`).join("")
      : '<div class="cw-note">文案工坊还没生成标题四档，可直接在下面手写。</div>';
    $("rvTitleInput").value = st.headline1 || "";
    $("rvTitleCount").textContent = `${Array.from(st.headline1 || "").length} 字`;
    $("rvTitleBadge").textContent = st.headline1 ? "已设" : "未设";

    // 文案：每 P 钩子 + 正文
    $("rvPCount").textContent = `${st.slides.length} P`;
    $("rvPList").innerHTML = st.slides.map((sl, i) => {
      const { hook, body } = parseSlideCopy(sl.copy);
      const n = plainLen(body);
      const anim = sl.raea && sl.srcName === sl.raea.assetName ? sl.raea : null;
      const animChip = anim
        ? `<span class="badge pine" title="${esc(anim.templateName || "代码动画")}">◈ ${esc((anim.templateName || "代码动画").replace(/^深色·/, ""))}</span>`
        : `<span class="badge" title="这一幕还没有代码动画">◈ 无动画</span>`;
      return `
        <div class="rv-p" data-rvp="${i}">
          <div class="rv-p-hd">
            <span class="rv-p-num">P${i + 1} · ${sl.dur}s</span>
            <div class="flex-row">
              ${animChip}
              <button type="button" class="btn btn-xs" data-rvpanim="${i}" title="用当前文案重新生成这一幕的深色仪表盘动画">重生动画</button>
              <span class="cw-count ${n === 0 ? "" : (n >= 70 && n <= 95) ? "ok" : "bad"}" data-role="count">${n} 字</span>
              <button type="button" class="cw-mark-btn gold" data-mark="圈">＋[圈]</button>
              <button type="button" class="cw-mark-btn" data-mark="红线">＋[红线]</button>
              <button type="button" class="btn btn-xs btn-danger" data-rvpdel="${i}">删除</button>
            </div>
          </div>
          <div class="field"><div class="field-lbl"><span>钩子</span></div><input class="inp" data-role="hook" value="${esc(hook)}" /></div>
          <div class="field"><div class="field-lbl"><span>正文</span></div><textarea class="ta" rows="3" data-role="body">${esc(body)}</textarea></div>
          <div class="rv-p-cap">画面：${esc(sl.caption || "")}</div>
        </div>`;
    }).join("");

    // 封面
    const hasCover = Boolean(st.coverImg);
    const img = $("rvCoverImg");
    if (st.coverDataUrl) img.src = st.coverDataUrl;
    img.classList.toggle("show", hasCover);
    $("rvCoverEmpty").style.display = hasCover ? "none" : "";
    $("rvCoverMeta").textContent = hasCover ? (st.coverName || "封面") : "—";
    $("rvCoverBadge").textContent = hasCover ? (st.coverName || "已生成") : "未生成";
    $("rvChkCover").checked = Boolean(st.coverEnabled);
    $("rvCoverDur").value = st.coverDur;
    $("rvCoverDurVal").textContent = `${Number(st.coverDur).toFixed(1)} 秒`;

    rvRenderScan();
  }

  function rvBind() {
    if (!$("rvTitleList")) return;

    // 标题：点选一档
    $("rvTitleList").addEventListener("click", (e) => {
      const row = e.target.closest("[data-rvtitle]");
      if (!row) return;
      const d = store.deliv || emptyDeliv();
      const [k, i] = row.dataset.rvtitle.split("|");
      const t = (d.titles[k] || [])[Number(i)] || "";
      if (!t) return;
      d.titlePick = row.dataset.rvtitle;
      const ln = splitTitleLines(t);
      const st = window.StudioBridge.getState();
      st.headline1 = ln.h1 || t;
      st.headline2 = ln.h2;
      st.headline3 = ln.h3;
      window.StudioBridge.redraw();
      rvSync();
      scheduleSave();
    });

    // 标题：手改（支持三行，用 / 分隔）
    $("rvTitleInput").addEventListener("input", (e) => {
      const ln = splitTitleLines(e.target.value);
      const st = window.StudioBridge.getState();
      st.headline1 = ln.h1 || e.target.value;
      st.headline2 = ln.h2;
      st.headline3 = ln.h3;
      $("rvTitleCount").textContent = `${Array.from(e.target.value).length} 字`;
      window.StudioBridge.redraw();
      document.querySelectorAll("#rvTitleList .rv-title-row").forEach((r) => {
        const on = r.querySelector("span:last-child").textContent === e.target.value;
        r.classList.toggle("sel", on);
        const radio = r.querySelector("input");
        if (radio) radio.checked = on;
      });
    });

    // 文案：逐字写回画布，并同步文案工坊的模型
    $("rvPList").addEventListener("input", (e) => {
      const block = e.target.closest(".rv-p");
      if (!block) return;
      const i = Number(block.dataset.rvp);
      const hook = block.querySelector('[data-role="hook"]').value;
      const body = block.querySelector('[data-role="body"]').value;
      window.StudioBridge.setSlideCopy(i, hook, body);
      const d = store.deliv || emptyDeliv();
      if (d.ps[i]) { d.ps[i].hook = hook; d.ps[i].body = body; }
      const c = block.querySelector('[data-role="count"]');
      if (c) {
        const n = plainLen(body);
        c.textContent = `${n} 字`;
        c.className = "cw-count " + (n === 0 ? "" : (n >= 70 && n <= 95) ? "ok" : "bad");
      }
      renderPScript();
      scheduleSave();
    });

    // 文案：标注 / 增删 / 重生动画
    $("rvPList").addEventListener("click", async (e) => {
      const ra = e.target.closest("[data-rvpanim]");
      if (ra) {
        if (!window.RaibbitAnim || !window.RaibbitAnim.autoOne) { toast("代码动画模块未就绪", "err"); return; }
        const i = Number(ra.dataset.rvpanim);
        const sl = window.StudioBridge.getState().slides[i];
        if (!sl) return;
        const old = ra.textContent;
        ra.disabled = true; ra.textContent = "生成中…";
        try {
          const tplId = (sl.raea && sl.raea.template) || window.RaibbitAnim.pickTemplate({ title: sl.name || "", body: window.StudioBridge.stripMarkup(sl.copy || ""), hook: "", sentences: (window.StudioBridge.stripMarkup(sl.copy || "") || "").split(/[。！？!?；;\n]+/).filter(Boolean) });
          await window.RaibbitAnim.autoOne(sl.id, tplId, null);
          toast(`P${i + 1} 动画已重新生成`, "ok");
          rvSync();
        } catch (err) {
          toast("动画生成失败：" + ((err && err.message) || err), "err");
        } finally { ra.disabled = false; ra.textContent = old; }
        return;
      }
      const mark = e.target.closest("[data-mark]");
      if (mark) {
        const block = mark.closest(".rv-p");
        const ta = block && block.querySelector('[data-role="body"]');
        if (ta) wrapSelection(ta, mark.dataset.mark);
        return;
      }
      const del = e.target.closest("[data-rvpdel]");
      if (del) {
        const i = Number(del.dataset.rvpdel);
        const d = store.deliv || emptyDeliv();
        if (d.ps.length <= 1) { toast("至少保留 1 个 P", "info"); return; }
        if (!window.StudioBridge.removeSlide(i)) { toast("删除失败", "err"); return; }
        d.ps.splice(i, 1);
        renderPScript();
        rvSync();
        scheduleSave();
      }
    });

    $("rvAddP").addEventListener("click", () => {
      const d = store.deliv || emptyDeliv();
      if (d.ps.length >= 4) { toast("最多 4P", "info"); return; }
      if (!window.StudioBridge.addSlide("", "", "")) { toast("新增失败", "err"); return; }
      d.ps.push({ hook: "", body: "", visual: "" });
      renderPScript();
      rvSync();
      scheduleSave();
    });

    $("rvGoCopyTab").addEventListener("click", () => window.StudioBridge.activateTab("copy"));

    // 封面
    $("rvBtnGenCover").addEventListener("click", async () => {
      const st = window.StudioBridge.getState();
      const title = st.headline1 || ($("cwTitle").value || "").trim() || "AI 生命科学前沿";
      st.autoDualOnCover = false;
      await window.StudioBridge.generateCover(otCoverPrompt(title));
      rvSync();
    });
    $("rvBtnUploadCover").addEventListener("click", () => $("rvCoverFile").click());
    $("rvCoverFile").addEventListener("change", (e) => {
      const f = e.target.files[0];
      e.target.value = "";
      if (!f) return;
      window.StudioBridge.loadCoverFile(f);
      rvSync();
    });
    $("rvBtnClearCover").addEventListener("click", () => {
      const st = window.StudioBridge.getState();
      st.coverImg = null; st.coverDataUrl = ""; st.coverName = ""; st.coverEnabled = false;
      window.StudioBridge.sync();
      rvSync();
    });
    $("rvChkCover").addEventListener("change", (e) => {
      const st = window.StudioBridge.getState();
      st.coverEnabled = e.target.checked;
      window.StudioBridge.sync();
    });
    $("rvCoverDur").addEventListener("input", (e) => {
      const st = window.StudioBridge.getState();
      st.coverDur = parseFloat(e.target.value);
      $("rvCoverDurVal").textContent = `${st.coverDur.toFixed(1)} 秒`;
      window.StudioBridge.sync();
    });

    // 扫描 / 导出 / 回文案工坊
    $("rvBtnScan").addEventListener("click", rvRenderScan);
    $("rvBtnExport").addEventListener("click", () => window.StudioBridge.exportVideo());
    $("rvBtnGoCopy").addEventListener("click", () => switchView("copy"));
  }

  function otBind() {
    $("otItemList").addEventListener("click", (e) => {
      const b = e.target.closest("[data-otitem]");
      if (!b) return;
      const items = window.RadarBridge ? window.RadarBridge.getItems() : [];
      const it = items.find((x) => x.id === b.dataset.otitem);
      if (it) otPickItem(it);
    });
    $("otUseManual").addEventListener("click", otUseManual);
    $("otRefresh").addEventListener("click", otRenderItems);
    $("otGenAngles").addEventListener("click", otGenAngles);
    $("otAngleList").addEventListener("click", (e) => {
      const b = e.target.closest("[data-otangle]");
      if (!b) return;
      take.angleIdx = Number(b.dataset.otangle);
      document.querySelectorAll(".ot-angle").forEach((x) => x.classList.toggle("sel", x === b));
      otRun();
    });
    $("otSkipAngle").addEventListener("click", () => {
      take.angleIdx = -1;
      otRun();
    });
    $("otRestart").addEventListener("click", () => {
      if (take.running) { toast("正在生成中，先等它跑完", "info"); return; }
      take.item = null;
      take.angles = [];
      take.angleIdx = -1;
      otRenderItems();
      otSetStage("pick");
    });
    $("otRetry").addEventListener("click", otRun);
    $("otGoReview").addEventListener("click", () => {
      switchView("video");
      window.StudioBridge.activateTab("review");
      rvSync();
    });
    const cancelBtn = $("otCancelAnim");
    if (cancelBtn) cancelBtn.addEventListener("click", () => { if (take.animAbort) take.animAbort.abort(); });
    const retryAnim = $("otRetryAnim");
    if (retryAnim) retryAnim.addEventListener("click", async () => {
      const idxs = take.animFailed || [];
      if (!idxs.length || !window.RaibbitAnim) return;
      retryAnim.hidden = true;
      const st = window.StudioBridge.getState();
      const slides = idxs.map((i) => st.slides[i]).filter(Boolean).map((sl, i) => ({ idx: st.slides.indexOf(sl), slideId: sl.id, name: "P" + (st.slides.indexOf(sl) + 1), caption: sl.caption || "" }));
      if (!slides.length) return;
      otMark("anim", "run", `重试 ${slides.length} 幕…`);
      const ac = new AbortController();
      take.animAbort = ac;
      if (cancelBtn) cancelBtn.hidden = false;
      try {
        const rs = await window.RaibbitAnim.autoGenerateAll(slides, (d, t, l, s) => otMark("anim", s || "run", `${d}/${t} · ${l}`), ac.signal);
        const left = rs.filter((r) => !r.ok).map((r) => r.idx);
        take.animFailed = left;
        otMark("anim", left.length ? "warn" : "ok", left.length ? `仍有 ${left.length} 幕失败` : "失败幕已补齐");
        retryAnim.hidden = !left.length;
        if (!left.length && window.RaibbitAssets) window.RaibbitAssets.saveProject(true);
      } catch (e) {
        otMark("anim", "warn", "重试中断：" + ((e && e.message) || e));
        retryAnim.hidden = false;
      } finally {
        if (cancelBtn) cancelBtn.hidden = true;
      }
    });
  }

  /* ---------------------------------------------------------------------
     启动
     --------------------------------------------------------------------- */
  function boot() {
    store.item = lsJson(LS_ITEM, null);
    store.deliv = lsJson(LS_DELIV, null) || emptyDeliv();
    if (!store.deliv.ps || !store.deliv.ps.length) store.deliv.ps = [{ hook: "", body: "", visual: "" }];

    loadAcct();
    if (store.item) fillFormFromItem();
    refreshChip();
    renderAll();
    renderChecklist();
    bind();
    otBind();
    rvBind();
    if (window.RaibbitAuth) {
      window.RaibbitAuth.onClaimed = (task, opts) => adoptTask(task, opts);
      window.RaibbitAuth.onChange = () => { renderTaskBar(); };
      // 二级工作区的面包屑：回到一级任务大厅
      window.RaibbitAuth.onBack = () => { switchView("tasks"); };
    }
    otSetStage("pick");

    // 一级是任务大厅；没有正在做的任务时一律落在大厅
    switchView("tasks");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
