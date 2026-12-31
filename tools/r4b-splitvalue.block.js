  function splitValue(raw) {
    const s = String(raw == null ? "" : raw).trim();
    const h = numHits(s, true)[0];
    if (!h) return null;
    // 第 4 轮：分数（2/3、1／4）整体当数值，不再只取分子（「回升约2/3」不会变成「2」）
    const frac = s.slice(h.index).match(/^(\d+)\s*[/／]\s*(\d+)(?![\d.])/);
    const end = frac ? h.index + frac[0].length : h.end;
    const before = s.slice(0, h.index).replace(HEDGE_BEFORE, "");
    const after = s.slice(end).replace(/^\s*(?:左右|以上|以内|以下)/, "");
    return { hit: h, value: frac ? frac[1] + "/" + frac[2] : h.disp, rest: tidy(before + " " + after) };
  }
