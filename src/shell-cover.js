/* 封面生成面板（封面片头标签页顶部）：提示词 + 参考图上传 + 生成并应用。
   有参考图走 StudioBridge.generateCoverWithRef（xAI /images/edits JSON，其他 OpenAI 兼容 multipart），
   无参考图走 generateCoverPlain（原 /images/generations，已带 xAI size 适配）。 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const SB = () => window.StudioBridge;
  let refDataUrl = "";

  function msg(text, kind = "") {
    const el = $("cvMsg");
    if (!el) return;
    el.textContent = text || "";
    el.className = "cv-msg" + (kind ? " is-" + kind : "");
    el.hidden = !text;
  }

  function refreshBadge() {
    const badge = $("cvGenBadge");
    if (!badge || !SB()) return;
    const cfg = SB().coverCfg ? SB().coverCfg() : null;
    if (!cfg || !cfg.base || !cfg.key || !cfg.model) {
      badge.textContent = "未配置生图模型";
      badge.className = "badge";
    } else {
      badge.textContent = (cfg.isXai ? "xAI" : "OpenAI 兼容") + " · " + cfg.model;
      badge.className = "badge pine";
    }
  }

  function showRef(file) {
    if (!file) return;
    const r = new FileReader();
    r.onload = () => {
      refDataUrl = String(r.result || "");
      const img = $("cvRefImg"), ph = $("cvRefPh"), clear = $("cvRefClear");
      if (img) { img.src = refDataUrl; img.hidden = false; }
      if (ph) ph.hidden = true;
      if (clear) clear.hidden = false;
      msg(`参考图已载入：${file.name}`, "ok");
    };
    r.onerror = () => msg("参考图读取失败", "err");
    r.readAsDataURL(file);
  }

  function clearRef() {
    refDataUrl = "";
    const img = $("cvRefImg"), ph = $("cvRefPh"), clear = $("cvRefClear"), inp = $("cvRefFile");
    if (img) { img.src = ""; img.hidden = true; }
    if (ph) ph.hidden = false;
    if (clear) clear.hidden = true;
    if (inp) inp.value = "";
  }

  async function generate() {
    const sb = SB();
    if (!sb) return msg("工坊桥接未就绪", "err");
    const cfg = sb.coverCfg ? sb.coverCfg() : null;
    // 服务端代理模式下前端 key 为空，key 只在服务器环境变量；拦截器会改道 /api/ai/image。
    if (!cfg || !cfg.base || !cfg.model || (!cfg.key && !window.__AI_CONFIGURED)) {
      msg("请先在「AI」标签页 → 生图模型接入填写 Base URL / Key / 模型名", "warn");
      return;
    }
    let prompt = $("cvPrompt").value.trim();
    if (!prompt) {
      prompt = sb.topicPrompt ? sb.topicPrompt() : "";
      if (!prompt) return msg("请填写封面提示词（或先在 AI 标签页写本期选题）", "warn");
      $("cvPrompt").value = prompt;
    }
    const btn = document.querySelector('#cvGenCard [data-cv="gen"]');
    if (btn) btn.disabled = true;
    msg(refDataUrl ? "正在按参考图生成封面（图生图）…" : "正在生成封面…");
    try {
      if (refDataUrl) {
        const src = await sb.generateCoverWithRef(prompt, refDataUrl);
        await sb.applyCoverImage(src);
      } else {
        await sb.generateCoverPlain(prompt);
      }
      msg("封面已生成并应用。可在下方手动微调或重新生成。", "ok");
      if (window.RaibbitAssets && window.RaibbitAssets.saveProject) window.RaibbitAssets.saveProject(false);
    } catch (e) {
      msg("封面生成失败：" + (e && e.message ? e.message : String(e)), "err");
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function bind() {
    const card = $("cvGenCard");
    if (!card) return;
    card.addEventListener("click", (e) => {
      const b = e.target.closest("[data-cv]");
      if (!b) return;
      const act = b.dataset.cv;
      if (act === "gen") generate();
      else if (act === "fromtopic") {
        const sb = SB();
        const p = sb && sb.topicPrompt ? sb.topicPrompt() : "";
        if (!p) return msg("先在「AI」标签页填写本期选题，再点这个按钮", "warn");
        $("cvPrompt").value = p;
        msg("已按选题生成提示词，可改写后点「生成封面并应用」", "");
      } else if (act === "settings") {
        const sb = SB();
        if (sb && sb.activateTab) sb.activateTab("agent");
      }
    });
    const drop = $("cvRefDrop");
    if (drop) {
      drop.addEventListener("click", (e) => {
        if (e.target.closest("#cvRefClear")) return;
        $("cvRefFile").click();
      });
      drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("is-over"); });
      drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
      drop.addEventListener("drop", (e) => {
        e.preventDefault(); drop.classList.remove("is-over");
        if (e.dataTransfer.files && e.dataTransfer.files[0]) showRef(e.dataTransfer.files[0]);
      });
    }
    const inp = $("cvRefFile");
    if (inp) inp.addEventListener("change", (e) => { if (e.target.files && e.target.files[0]) showRef(e.target.files[0]); });
    const clear = $("cvRefClear");
    if (clear) clear.addEventListener("click", (e) => { e.stopPropagation(); clearRef(); });
  }

  function boot() { bind(); refreshBadge(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  window.RaibbitCover = { refreshBadge };
})();
