function Bubble({ x, text, color }) {
  // 第 4 轮：气泡跟画布一起缩放（字号、内边距、边框、最大宽度都乘 kitU），并且贴着面板底部、放在图标右边；
  // 原来从面板顶部往下挂，面板一矮就盖住左上方的名称（「司美格鲁肽组」只露出「司美格鲁」）
  // 气泡内宽 = 320 - 左右内边距 32；字号跟 kitFit 走（6 字以内优先缩成一行，避免「正常进食速 / 度」孤字）
  const u = kitU();
  const t = kitFit(text || "", 288, 2, 56, 44);
  return (
    <Animate enter={pop()} at={30} style={{ position: "absolute", left: x, bottom: Math.round(16 * u), background: C.white, border: Math.max(2, Math.round(3 * u)) + "px solid " + color, borderRadius: Math.round(18 * u), padding: Math.round(8 * u) + "px " + Math.round(16 * u) + "px", maxWidth: Math.round(320 * u) }}>
      {t.lines.map((s, i) => <div key={i} style={{ fontSize: Math.round(t.size * u), color: C.ink, fontWeight: 800, whiteSpace: "nowrap", lineHeight: 1.2 }}>{s}</div>)}
    </Animate>
  );
}

