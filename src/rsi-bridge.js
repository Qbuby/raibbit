/* =========================================================================
   RSI 对标桥：参考爆款入库 / 列表 / 成片对标。
   结构画像由调用方（流水线）传入，本模块只负责与服务端的 HTTP 交互。
   ========================================================================= */
(() => {
  "use strict";
  const api = async (path, opts) => {
    const r = await fetch(path, opts);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || ("HTTP " + r.status));
    return j;
  };

  window.RaibbitRSI = {
    async listReferences() {
      const j = await api("/api/references");
      return j.items || [];
    },
    async importReference(file, title) {
      const qs = new URLSearchParams();
      qs.set("title", title || file.name || "参考爆款");
      qs.set("name", file.name || "reference.mp4");
      qs.set("benchmark", "1");
      const r = await api("/api/references/import?" + qs.toString(), {
        method: "POST", headers: { "content-type": file.type || "video/mp4" }, body: file
      });
      return r.reference || {};
    },
    async removeReference(id) {
      return api("/api/references/" + encodeURIComponent(id), { method: "DELETE" });
    },
    /** ourStructure: {titleLines, cardTypes, hookTypes, markupCount, coverHasText, slideCount, fps, duration} */
    async compare(ourStructure) {
      return api("/api/rsi/compare", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ourStructure: ourStructure || {} })
      });
    }
  };
})();
