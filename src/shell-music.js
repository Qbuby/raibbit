/* 开源配乐库面板：搜曲 / 试听 / 导入 / 设为配乐。走服务端 /api/music/*，
   配乐通过 StudioBridge.setFileBgm 接进工坊音频引擎（同源，不污染导出画布）。 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const SB = () => window.StudioBridge;
  let tracks = [], imported = [], busy = false;
  let previewEl = null;

  async function api(path, opts) {
    if(/^\/api\/assets(?:\?|$)/.test(path)){
      const token=localStorage.getItem('raibbit_auth_token');
      if(token)opts={...opts,headers:{...opts?.headers,authorization:'Bearer '+token}};
    }
    const r = await fetch(path, opts);
    let j; try { j = await r.json(); } catch (e) { throw new Error(`服务返回异常 HTTP ${r.status}`); }
    if (!r.ok || j.error) throw new Error(j.error || `HTTP ${r.status}`);
    return j;
  }

  function msg(text, kind = "") {
    const el = $("cwMusicMsg");
    if (!el) return;
    el.textContent = text || "";
    el.className = "mu-msg" + (kind ? " is-" + kind : "");
    el.hidden = !text;
  }

  function renderCurrent() {
    const box = $("cwMusicCurrent");
    if (!box) return;
    const cur = SB() && SB().getFileBgm && SB().getFileBgm();
    if (!cur) { box.innerHTML = '<span class="mu-dim">未选择配乐 · 当前用合成钢琴/弦乐</span>'; return; }
    box.innerHTML = `<div class="mu-now"><strong>${esc(cur.name)}</strong><span>${esc([cur.license, cur.attribution].filter(Boolean).join(" · "))}</span><button type="button" class="btn btn-xs" data-mu="clear">清除</button></div>`;
  }

  function renderList() {
    const box = $("cwMusicList");
    if (!box) return;
    if (!imported.length) { box.innerHTML = '<div class="mu-empty">还没有导入配乐。搜一首点「导入」后会转码成 m4a 存在服务端。</div>'; return; }
    const cur = SB() && SB().getFileBgm && SB().getFileBgm();
    box.innerHTML = imported.map((a) => {
      const on = cur && cur.assetId === a.id;
      return `<div class="mu-row ${on ? "is-on" : ""}">
        <div class="mu-info"><strong>${esc(a.name)}</strong><span>${esc([a.attribution, a.license].filter(Boolean).join(" · ") || "无署名要求")} · ${(a.bytes / 1048576).toFixed(1)} MB</span></div>
        <button type="button" class="btn btn-xs ${on ? "btn-gold" : ""}" data-mu="use" data-id="${esc(a.id)}">${on ? "已设为配乐" : "设为配乐"}</button>
      </div>`;
    }).join("");
  }

  function renderResults() {
    const box = $("cwMusicResults");
    if (!box) return;
    if (!tracks.length) { box.innerHTML = busy ? '<div class="mu-empty">搜索中…</div>' : ""; return; }
    box.innerHTML = tracks.map((t, i) => `
      <div class="mu-row"><div class="mu-info"><strong>${esc(t.name)}</strong><span>${t.seconds ? t.seconds + " 秒 · " : ""}${esc(t.license || "许可证待查")} · ${esc(t.artist || "作者未标注")}</span></div>
      <div class="mu-acts"><button type="button" class="btn btn-xs" data-mu="preview" data-i="${i}">试听</button><button type="button" class="btn btn-xs btn-gold" data-mu="import" data-i="${i}">导入</button></div></div>`).join("");
  }

  async function loadImported() {
    try {
      const { items } = await api("/api/assets?type=audio");
      imported = (items || []).filter((a) => (a.tags || []).includes("bgm") || a.source === "wikimedia-commons");
      renderList();
    } catch (e) { /* 素材库暂不可用不阻塞 */ }
  }

  async function useAsset(id) {
    const a = imported.find((x) => x.id === id);
    if (!a || !SB()) return;
    const sel = { assetId: a.id, name: a.name, license: a.license || "", attribution: a.attribution || "", url: "/api/assets/" + a.id + "/file" };
    SB().getState().bgmStyle = "file";
    await SB().setFileBgm(sel);
    SB().sync && SB().sync();
    renderCurrent(); renderList();
    msg(`已设为配乐：${a.name}（署名随工程保存）`, "ok");
    if (window.RaibbitAssets && window.RaibbitAssets.saveProject) window.RaibbitAssets.saveProject(false);
  }

  function clearCurrent() {
    if (!SB()) return;
    SB().setFileBgm(null);
    SB().getState().bgmStyle = "piano";
    SB().sync && SB().sync();
    renderCurrent(); renderList();
    if (window.RaibbitAssets && window.RaibbitAssets.saveProject) window.RaibbitAssets.saveProject(false);
  }

  function bind() {
    const box = $("muCard");
    if (!box) return;
    box.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-mu]");
      if (!b) return;
      try {
        const act = b.dataset.mu;
        if (act === "search") {
          const q = $("cwMusicQuery").value.trim();
          if (!q) return msg("先输入关键词，如 ambient piano / cinematic", "warn");
          busy = true; msg("正在搜 Wikimedia Commons…"); renderResults();
          try {
            const { tracks: list } = await api("/api/music/search?q=" + encodeURIComponent(q) + "&limit=10");
            tracks = list || [];
            msg(tracks.length ? `找到 ${tracks.length} 首。试听直接播 Commons 转码流。` : "没找到，换个关键词试试", tracks.length ? "" : "warn");
          } finally { busy = false; renderResults(); }
        } else if (act === "preview") {
          const t = tracks[Number(b.dataset.i)];
          if (!t) return;
          if (!previewEl) { previewEl = document.createElement("audio"); previewEl.preload = "auto"; document.body.appendChild(previewEl); }
          previewEl.src = t.url;
          await previewEl.play();
          msg(`试听中：${t.name}`, "");
        } else if (act === "import") {
          const t = tracks[Number(b.dataset.i)];
          if (!t) return;
          msg("正在下载并转码（首次可能要十几秒）…");
          const { asset } = await api("/api/music/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(t) });
          await loadImported();
          await useAsset(asset.id);
        } else if (act === "use") {
          await useAsset(b.dataset.id);
        } else if (act === "clear") {
          clearCurrent();
        }
      } catch (err) { msg(err.message || String(err), "err"); }
    });
    const inp = $("cwMusicQuery");
    if (inp) inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); box.querySelector('[data-mu="search"]').click(); } });
  }

  function boot() { bind(); loadImported(); renderCurrent(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  window.RaibbitMusic = {
    restore(sel) {
      if (!sel || !sel.assetId || !SB()) return;
      const url = "/api/assets/" + sel.assetId + "/file";
      SB().getState().bgmStyle = "file";
      SB().setFileBgm({ ...sel, url }).then(() => { SB().sync && SB().sync(); renderCurrent(); renderList(); });
    }
  };
})();
