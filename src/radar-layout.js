/* 爆料雷达版面：指令条上的三个摘要（赛道 / 时间 / 信源）+ 设置面板的展开收起。
   分段按钮的选中态由雷达原型脚本维护（它点一下会整串改写 className），这里只读不写。 */
(() => {
  "use strict";
  const root = document.getElementById("view-radar");
  const panel = document.getElementById("rdSettings");
  if (!root || !panel) return;

  const ACTIVE = /\bbg-gold\/20\b/;
  const el = (id) => document.getElementById(id);
  const active = (sel) => Array.from(root.querySelectorAll(sel)).find((b) => ACTIVE.test(b.className)) || null;
  const text = (node) => (node ? node.textContent.replace(/\s+/g, " ").trim() : "");
  const md = (v) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ""));
    return m ? `${m[2]}/${m[3]}` : "";
  };

  function refresh() {
    const set = (k, v) => {
      const node = root.querySelector(`[data-rdsum="${k}"]`);
      if (node && node.textContent !== v) node.textContent = v;
    };
    const topic = text(active(".topic-btn"));
    const days = text(active(".day-preset"));
    const preset = text(active(".src-preset"));
    const n = root.querySelectorAll(".src-chk:checked").length;

    set("topic", topic || "未选");
    set("range", days || [md(el("inpStartDate") && el("inpStartDate").value), md(el("inpEndDate") && el("inpEndDate").value)].filter(Boolean).join(" – ") || "自定");
    set("src", `${n} 个信源${preset ? " · " + preset : ""}`);
  }

  // 原型脚本的点击处理会改按钮 className / 勾选态，等它跑完再读
  const later = () => setTimeout(refresh, 0);

  root.addEventListener("click", (e) => {
    if (e.target.closest("[data-rdopen]")) {
      panel.hidden = !panel.hidden;
      root.classList.toggle("rd-set-open", !panel.hidden);
    }
    later();
  });
  for (const ev of ["change", "input"]) root.addEventListener(ev, later);

  refresh();
})();
