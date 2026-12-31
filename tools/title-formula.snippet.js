  /** ---- 爆款标题公式（对齐参考片：情绪词 + “引号热词” + 具名机构 + 数字 + 「？」）---- */
  const TITLE_EMO = /^(震惊|炸裂|炸锅|离谱)/;
  // 与合规词库「强情绪体·恐慌风险」一致：涉及这些内容时不自动加情绪词
  const TITLE_PANIC = /(致癌|致命|死亡|绝症|恐慌|要命)/;
  // 视觉宽度：半角字母/数字/空格算半个字（「AI」不再按 2 个字算）
  const titleLen = (s) => [...String(s || "").replace(/[“”"「」]/g, "")].reduce((n, ch) => n + (ch.charCodeAt(0) < 128 ? 0.5 : 1), 0);
  const titleSegs = (t) => String(t || "").split(/\s*\/\s*/).map((x) => x.trim()).filter(Boolean);

  /** 标题体检：hard 触发 RSI 重写；soft 只随反馈带上，不单独触发 */
  function titleIssues(t) {
    const segs = titleSegs(t);
    const all = segs.join("");
    const hard = [];
    const soft = [];
    if (segs.length !== 3) hard.push("要正好 3 行（现在 " + segs.length + " 行）");
    if (segs.some((s) => titleLen(s) > 16)) hard.push("每行 ≤16 字（半角字母数字算半字）");
    else if (segs.some((s) => titleLen(s) > 14)) soft.push("每行最好 ≤14 字");
    if (!/[“"「][^“”"「」]{1,9}[”"」]/.test(all)) hard.push("缺 1 组 “” 引号热词");
    if (!/[？?]/.test(all)) hard.push("缺「？」设问");
    if (!/\d|[一二两三四五六七八九十百千万亿]+(个|只|人|名|年|天|倍|成|种|项|次)/.test(all)) soft.push("缺具体数字");
    if (segs.length === 3 && !/[？?]$/.test(segs[2])) soft.push("末行最好以「？」收尾");
    return { hard, soft };
  }

  /** 确定性修补（不调模型）：补引号热词——给首个「能/可以/会…」谓语短语加 “”；补情绪词——原文自带或打假题材时加「震惊，」 */
  function fixTitle(t, wantEmo) {
    const segs = titleSegs(t);
    if (segs.length !== 3) return t;
    if (!/[“"「]/.test(segs.join(""))) {
      for (let i = 0; i < 3; i++) {
        const m = segs[i].match(/^(.+?[^智功性潜技本才体动电热核产效储赋可万社机协学都大年约聚开省依转])((?:就能|竟能|可以|能够|竟然|能|会|靠|让|变成|成了)[^，,。？?！!“”"吗呢吧]{1,6})([吗呢吧]?[？?！!]?)$/);
        if (m) { segs[i] = m[1] + "“" + m[2] + "”" + m[3]; break; }
      }
    }
    if (wantEmo && !TITLE_EMO.test(segs[0]) && !TITLE_PANIC.test(segs.join("")) && titleLen(segs[0]) + 3 <= 14) {
      segs[0] = "震惊，" + segs[0];
    }
    return segs.join(" / ");
  }

  /** 模型结果灌进页面前先过一遍标题公式（改的是模型原始结果，DOM 与 store 自然一致） */
  function plEnforceTitles(o, item) {
    if (!o || !o.titles || typeof o.titles !== "object") return;
    const src = ((item && item.titleZh) || "") + " " + ((item && item.summaryZh) || "");
    const wantEmo = store.tone === "debunk" || /(震惊|炸裂|炸锅|离谱)/.test(src);
    Object.keys(o.titles).forEach((k) => {
      const v = o.titles[k];
      if (Array.isArray(v)) o.titles[k] = v.map((t) => fixTitle(String(t), wantEmo));
      else if (v) o.titles[k] = fixTitle(String(v), wantEmo);
    });
  }

  /** 选定标题仍有硬伤 → 作为一条对标差距（格式同服务端：「维度：现状 → 应改成」），驱动 RSI 重写 */
  function plTitleGap() {
    const titles = (store.deliv && store.deliv.titles) || {};
    const t = pickedTitle() || (titles.A || [])[0] || "";
    if (!t) return [];
    const r = titleIssues(t);
    if (!r.hard.length) return [];
    return ["封面标题：「" + t + "」" + r.hard.concat(r.soft).join("、") + " → 按爆款公式重写（情绪词 + “引号热词” + 具名机构 + 数字 + 末行「？」）"];
  }
