/* =========================================================================
   素材库 + 工程（服务端持久化）
   - 资产一律走同源 /api/assets/:id/file，且以 File 形式交给工坊原始加载函数，
     所以不会污染 canvas，导出不受影响
   - 工程存在服务端；素材只存 assetId，工程 JSON 里不再塞 base64
   ========================================================================= */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
  const SB = () => window.StudioBridge;
  const LS_PROJECT = "raibbit_project_id";
  const LS_PROJECT_NAME = "raibbit_project_name";
  // 当前作品根 ID（服务端 /api/video-access/reserve 颁发，用于首条免费/返修/付费判定）
  let currentRootId = "";

  const TYPES = [
    { k: "master", name: "定稿底图", apply: "设为定稿底图" },
    { k: "cover", name: "封面", apply: "设为封面" },
    { k: "slide", name: "轮播素材", apply: "放入当前幕" },
    { k: "sticker", name: "贴纸", apply: "添加为贴纸" },
    { k: "audio", name: "音频", apply: "设为口播" }
  ];

  const ui = { type: "master", assets: [], busy: false };

  /* ------------------------------------------------------------------ 基础 */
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

  async function api(path, opts) {
    if(/^\/api\/assets(?:\?|$)/.test(path)){
      const token=localStorage.getItem('raibbit_auth_token');
      if(token)opts={...opts,headers:{...opts?.headers,authorization:'Bearer '+token}};
    }
    const r = await fetch(path, opts);
    const txt = await r.text();
    let data = null;
    try { data = txt ? JSON.parse(txt) : null; } catch (e) { /* 非 JSON 响应按状态码报错 */ }
    if (!r.ok) throw new Error((data && data.error) || `HTTP ${r.status}`);
    return data;
  }

  const listAssets = (type) => api(`/api/assets${type ? `?type=${encodeURIComponent(type)}` : ""}`);

  async function uploadAsset(type, file) {
    const r = await fetch(`/api/assets?type=${encodeURIComponent(type)}&name=${encodeURIComponent(file.name || "file")}`, {
      method: "POST",
      headers: { "content-type": file.type || "application/octet-stream" },
      body: file
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
    return data.asset;
  }

  const removeAsset = (id) => api(`/api/assets/${id}`, { method: "DELETE" });
  const assetUrl = (id) => `/api/assets/${id}/file`;

  /** withMeta：把素材元信息一并带回（代码动画需要里面的生成记录） */
  async function fileFromAsset(id, withMeta) {
    const meta = (await api(`/api/assets/${id}`)).asset;
    const blob = await (await fetch(assetUrl(id))).blob();
    const file = new File([blob], meta.name, { type: meta.mime || blob.type });
    return withMeta ? { file, meta } : file;
  }

  function fmtSize(n) {
    if (!n) return "0 B";
    if (n < 1024) return `${n} B`;
    if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / 1048576).toFixed(1)} MB`;
  }

  /* ------------------------------------------------------------------ 素材入库钩子 */
  async function onStudioFile(type, file, ctx) {
    if (!file || !SB()) return;
    try {
      const asset = await uploadAsset(type, file);
      const st = SB().getState();
      if (type === "master") st.masterAssetId = asset.id;
      else if (type === "cover") st.coverAssetId = asset.id;
      else if (type === "voice" || type === "audio") st.voiceAssetId = asset.id;
      else if (type === "slide") {
        const idx = ctx && ctx.idx != null ? ctx.idx : st.activeSlideIdx;
        const sl = st.slides[idx];
        if (sl) sl.assetId = asset.id;
      } else if (type === "sticker") {
        claimSticker(st, file.name, asset.id);
      }
      scheduleAutoSave();
      if (!$("modalAssets").classList.contains("hidden")) renderLibrary();
    } catch (e) {
      toast("素材入库失败：" + e.message, "err");
    }
  }

  // addStickerFromFile 是异步的（FileReader + 解码），等它把贴纸推进 state 再认领
  function claimSticker(st, name, assetId) {
    let tries = 0;
    const tick = () => {
      const hit = st.stickers.filter((s) => s.name === name && !s.assetId);
      if (hit.length) { hit[hit.length - 1].assetId = assetId; scheduleAutoSave(); return; }
      if (++tries < 60) setTimeout(tick, 100);
    };
    tick();
  }

  /* ------------------------------------------------------------------ 素材库界面 */
  function openLibrary(type) {
    if (type) ui.type = type;
    $("modalAssets").classList.remove("hidden");
    $("modalAssets").classList.add("flex");
    renderLibrary();
  }
  function closeLibrary() {
    $("modalAssets").classList.add("hidden");
    $("modalAssets").classList.remove("flex");
  }

  async function renderLibrary() {
    const tabs = $("asTabs");
    tabs.innerHTML = TYPES.map((t) =>
      `<button type="button" class="btn btn-xs ${t.k === ui.type ? "is-on" : ""}" data-astype="${t.k}">${t.name}</button>`
    ).join("");
    const meta = TYPES.find((t) => t.k === ui.type);
    $("asApplyHint").textContent = `「应用」会${meta.apply}。`;

    const grid = $("asGrid");
    grid.innerHTML = '<div class="as-empty">载入中…</div>';
    try {
      ui.assets = (await listAssets(ui.type)).items || [];
    } catch (e) {
      grid.innerHTML = `<div class="as-empty">读取素材库失败：${esc(e.message)}</div>`;
      return;
    }
    if (!ui.assets.length) {
      grid.innerHTML = '<div class="as-empty">这个分类还没有素材。点上面「上传到素材库」，或直接把文件拖进工坊对应位置（会自动入库）。</div>';
      return;
    }
    grid.innerHTML = ui.assets.map((a) => {
      const isImg = /^image\//.test(a.mime);
      const isVid = /^video\//.test(a.mime);
      const isAud = /^audio\//.test(a.mime);
      const thumb = isImg
        ? `<img class="as-thumb" src="${assetUrl(a.id)}" alt="" loading="lazy" />`
        : `<div class="as-thumb as-thumb-icon">${isVid ? "🎬" : isAud ? "🎵" : "📄"}</div>`;
      const dim = a.width && a.height ? `${a.width}×${a.height} · ` : "";
      const lic = a.license ? ` · ${esc(a.license)}` : "";
      return `
        <div class="as-card" data-asid="${esc(a.id)}">
          ${thumb}
          <div class="as-meta">
            <div class="as-name" title="${esc(a.name)}">${esc(a.name)}</div>
            <div class="as-sub">${dim}${fmtSize(a.bytes)}${lic}</div>
            ${a.attribution ? `<div class="as-sub">署名：${esc(a.attribution)}</div>` : ""}
          </div>
          <div class="as-acts">
            <button type="button" class="btn btn-xs btn-gold" data-asact="apply">应用</button>
            <button type="button" class="btn btn-xs btn-danger" data-asact="del">删除</button>
          </div>
        </div>`;
    }).join("");
  }

  async function applyAsset(id) {
    if (!SB()) return;
    try {
      const file = await fileFromAsset(id);
      const st = SB().getState();
      const type = ui.type;
      const idx = st.activeSlideIdx;
      const got = await fileFromAsset(id, type === "slide");
      await SB().loadAssetFile(type, got.file, { idx, autoSeek: false });

      // loadAssetFile 走的是原始函数，不会触发入库钩子，这里补记 assetId
      if (type === "master") st.masterAssetId = id;
      else if (type === "cover") st.coverAssetId = id;
      else if (type === "audio") st.voiceAssetId = id;
      else if (type === "slide") {
        const sl = st.slides[idx];
        if (sl) {
          sl.assetId = id;
          // 这段素材是代码动画渲染出来的：把生成记录一并带上，面板里能接着改参数重新生成
          const rec = window.RaibbitAnim ? window.RaibbitAnim.fromAsset(got.meta) : null;
          if (rec) sl.raea = rec;
        }
        if (/^video\//.test(got.file.type)) settleVideos([st.slides[idx]].filter(Boolean));
      }
      else if (type === "sticker") claimSticker(st, got.file.name, id);

      SB().sync();
      scheduleAutoSave();
      toast(`已${TYPES.find((t) => t.k === type).apply}`, "ok");
    } catch (e) {
      toast("应用素材失败：" + e.message, "err");
    }
  }

  /* ------------------------------------------------------------------ 工程 */
  const currentProjectId = () => { try { return localStorage.getItem(LS_PROJECT) || ""; } catch (e) { return ""; } };
  const currentProjectName = () => { try { return localStorage.getItem(LS_PROJECT_NAME) || ""; } catch (e) { return ""; } };
  function setCurrentProject(id, name) {
    try { localStorage.setItem(LS_PROJECT, id || ""); localStorage.setItem(LS_PROJECT_NAME, name || ""); } catch (e) {}
    const el = $("pjCurrent");
    if (el) el.textContent = id ? `${name || "未命名工程"}（${id}）` : "尚未保存过工程";
  }

  async function saveProject(silent) {
    if (!SB() || ui.busy) return null;
    const payload = SB().saveProjectPayload();
    if (!payload) { if (!silent) toast("生成工程数据失败", "err"); return null; }
    const name = ($("pjName").value || "").trim() || currentProjectName() || "未命名工程";
    payload.name = name;
    if (currentRootId && !payload.rootId) payload.rootId = currentRootId;
    ui.busy = true;
    try {
      const id = currentProjectId();
      const body = JSON.stringify(payload);
      const r = id
        ? await api(`/api/projects/${id}`, { method: "PUT", headers: { "content-type": "application/json" }, body })
        : await api("/api/projects", { method: "POST", headers: { "content-type": "application/json" }, body });
      setCurrentProject(r.project.id, r.project.name);
      if (!silent) toast("工程已保存到服务端", "ok");
      return r.project;
    } catch (e) {
      if (!silent) toast("保存工程失败：" + e.message, "err");
      return null;
    } finally {
      ui.busy = false;
    }
  }

  let autoTimer = null;
  function scheduleAutoSave() {
    if (autoTimer) clearTimeout(autoTimer);
    autoTimer = setTimeout(() => { saveProject(true); }, 1500);
  }

  /** 工坊的 loadProjectJson 是 FileReader 异步的，等它把 state 改稳再补素材 */
  async function waitStudioStable(maxMs = 4000) {
    const t0 = performance.now();
    let last = "";
    let stable = 0;
    while (performance.now() - t0 < maxMs) {
      const st = SB().getState();
      const sig = `${st.slides.length}|${st.masterMode}|${st.stickers.length}|${st.coverImg ? 1 : 0}|${st.copyTracks.length}`;
      if (sig === last) { if (++stable >= 3) return; } else { last = sig; stable = 0; }
      await new Promise((r) => setTimeout(r, 80));
    }
  }

  /**
   * 等几幕视频解出首帧，再让它们的播放位置对齐播放头。
   * 恢复工程 / 从素材库应用时用的是「不跳转」加载，视频会停在第 0 帧：
   * 代码动画的第 0 帧是空白纸面（入场动画还没开始），不对齐的话视窗里看着像什么都没挂上。
   */
  async function settleVideos(want) {
    const st = SB().getState();
    const t0 = performance.now();
    const ready = () => want.every((s) => s.videoEl && s.videoEl.readyState >= 2);
    while (!ready() && performance.now() - t0 < 4000) await new Promise((r) => setTimeout(r, 120));
    if (SB().resyncVideos) SB().resyncVideos();
    SB().redraw();
  }

  async function restoreMedia(project) {
    const st = SB().getState();
    const a = project.assets || {};
    if (a.master) { await SB().loadAssetFile("master", await fileFromAsset(a.master)); st.masterAssetId = a.master; }
    if (a.cover) { await SB().loadAssetFile("cover", await fileFromAsset(a.cover)); st.coverAssetId = a.cover; }
    if (a.voice) { await SB().loadAssetFile("voice", await fileFromAsset(a.voice)); st.voiceAssetId = a.voice; }

    const slides = Array.isArray(project.slides) ? project.slides : [];
    const videos = [];
    for (let i = 0; i < slides.length; i++) {
      const id = (a.slides || [])[i];
      if (id) {
        await SB().loadAssetFile("slide", await fileFromAsset(id), { idx: i, autoSeek: false });
        if (st.slides[i]) {
          st.slides[i].assetId = id;
          // 工坊载入工程时会重建 slide 对象，代码动画的生成记录要跟着素材补回来
          const rec = slides[i].raea;
          if (rec && rec.assetId === id) st.slides[i].raea = rec;
          if (slides[i].mediaType === "video") videos.push(st.slides[i]);
        }
      } else {
        await SB().restoreSlideMedia(i, slides[i]);
      }
    }
    for (const id of (a.stickers || [])) {
      if (!id) continue;
      try { await SB().loadAssetFile("sticker", await fileFromAsset(id)); } catch (e) { console.warn("[assets] 贴纸恢复失败", e); }
    }
    SB().sync();
    if (videos.length) settleVideos(videos);
  }

  async function loadProject(id, silent) {
    if (!SB()) return;
    try {
      const { project } = await api(`/api/projects/${id}`);
      const file = new File([JSON.stringify(project)], "project.json", { type: "application/json" });
      SB().loadProjectJson(file);
      await waitStudioStable();
      await restoreMedia(project);
      // 导出规格对齐参考片：载入工程后把 fps/码率拉到 60/12Mbps（工程里的旧值 30fps 不覆盖质量线）
      if (SB().getState) {
        SB().getState().exportFps = 60;
        SB().getState().exportBitrate = 12000000;
        SB().getState().exportFormat = "mp4";
      }
      // 开源配乐：恢复之前选的曲目（同源 URL，不污染导出）
      if (project.music && window.RaibbitMusic && window.RaibbitMusic.restore) window.RaibbitMusic.restore(project.music);
      else if (!project.music && window.StudioBridge && window.StudioBridge.setFileBgm) {
        // 工程里没记配乐 → 清掉当前文件配乐，回到合成钢琴
        window.StudioBridge.setFileBgm(null);
        if (window.StudioBridge.state) window.StudioBridge.state().bgmStyle = "piano";
      }
      setCurrentProject(project.id, project.name);
      currentRootId = project.rootId || project.id || "";
      $("pjName").value = project.name || "";
      if (!$("modalProjects").classList.contains("hidden")) renderProjects();
      if (!silent) toast("工程已载入", "ok");
      return true;
    } catch (e) {
      // 工程文件已经不在了（换了数据目录、被人删了）：记着的 id 作废，免得每次开页面都报一遍
      if (/不存在/.test(String(e && e.message))) { setCurrentProject("", ""); currentRootId = ""; }
      if (!silent) toast("载入工程失败：" + e.message, "err");
      return false;
    }
  }

  function openProjects() {
    $("pjName").value = currentProjectName() || "";
    setCurrentProject(currentProjectId(), currentProjectName());
    $("modalProjects").classList.remove("hidden");
    $("modalProjects").classList.add("flex");
    renderProjects();
  }
  function closeProjects() {
    $("modalProjects").classList.add("hidden");
    $("modalProjects").classList.remove("flex");
  }

  async function renderProjects() {
    const box = $("pjList");
    box.innerHTML = '<div class="as-empty">载入中…</div>';
    try {
      const items = (await api("/api/projects")).items || [];
      if (!items.length) {
        box.innerHTML = '<div class="as-empty">还没有保存过工程。点上面「保存当前工程」存第一份。</div>';
        return;
      }
      const cur = currentProjectId();
      box.innerHTML = items.map((p) => `
        <div class="pj-row ${p.id === cur ? "sel" : ""}" data-pjid="${esc(p.id)}">
          <div class="pj-info">
            <div class="pj-name">${esc(p.name)}</div>
            <div class="pj-sub">${esc((p.savedAt || "").replace("T", " ").slice(0, 16))} · ${p.slides} 幕 · ${esc(p.headline1 || "")}</div>
          </div>
          <div class="as-acts">
            <button type="button" class="btn btn-xs btn-gold" data-pjact="load">载入</button>
            <button type="button" class="btn btn-xs btn-danger" data-pjact="del">删除</button>
          </div>
        </div>`).join("");
    } catch (e) {
      box.innerHTML = `<div class="as-empty">读取工程列表失败：${esc(e.message)}</div>`;
    }
  }

  /* ------------------------------------------------------------------ 绑定 */
  function bind() {
    const btnAssets = $("appBtnAssets");
    if (btnAssets) btnAssets.addEventListener("click", () => openLibrary());
    const btnProjects = $("appBtnProjects");
    if (btnProjects) btnProjects.addEventListener("click", openProjects);

    $("asClose").addEventListener("click", closeLibrary);
    $("modalAssets").addEventListener("click", (e) => { if (e.target.id === "modalAssets") closeLibrary(); });
    $("asTabs").addEventListener("click", (e) => {
      const b = e.target.closest("[data-astype]");
      if (!b) return;
      ui.type = b.dataset.astype;
      renderLibrary();
    });
    $("asUpload").addEventListener("click", () => $("asFile").click());
    $("asFile").addEventListener("change", async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = "";
      if (!files.length) return;
      for (const f of files) {
        try { await uploadAsset(ui.type, f); } catch (err) { toast(`「${f.name}」入库失败：${err.message}`, "err"); }
      }
      renderLibrary();
    });
    $("asGrid").addEventListener("click", async (e) => {
      const card = e.target.closest("[data-asid]");
      const act = e.target.closest("[data-asact]");
      if (!card || !act) return;
      const id = card.dataset.asid;
      if (act.dataset.asact === "apply") { await applyAsset(id); return; }
      if (act.dataset.asact === "del") {
        try { await removeAsset(id); toast("已从素材库删除", "ok"); } catch (err) { toast("删除失败：" + err.message, "err"); }
        renderLibrary();
      }
    });

    $("pjClose").addEventListener("click", closeProjects);
    $("modalProjects").addEventListener("click", (e) => { if (e.target.id === "modalProjects") closeProjects(); });
    $("pjSave").addEventListener("click", () => saveProject(false));
    $("pjList").addEventListener("click", async (e) => {
      const row = e.target.closest("[data-pjid]");
      const act = e.target.closest("[data-pjact]");
      if (!row || !act) return;
      const id = row.dataset.pjid;
      if (act.dataset.pjact === "load") { closeProjects(); await loadProject(id, false); return; }
      if (act.dataset.pjact === "del") {
        try { await api(`/api/projects/${id}`, { method: "DELETE" }); } catch (err) { toast("删除失败：" + err.message, "err"); }
        if (id === currentProjectId()) { setCurrentProject("", ""); currentRootId = ""; }
        renderProjects();
      }
    });
  }

  function boot() {
    window.RaibbitAssets = {
      onStudioFile, openLibrary, openProjects, saveProject, loadProject,
      currentProjectId, getRootId: () => currentRootId,
      setRootId: (id) => { currentRootId = String(id || ""); },
      /** 开新作品：只清当前工程指针，不删除服务端旧工程 */
      newProject: () => { setCurrentProject("", ""); currentRootId = ""; try { $("pjName").value = ""; } catch (e) {} }
    };
    bind();
    setCurrentProject(currentProjectId(), currentProjectName());
    // 上次开着的工程自动恢复，刷新不丢
    const id = currentProjectId();
    if (id && SB()) loadProject(id, true).catch(() => {});
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
