function Bubble({ x0, text, color }) {
  // 第 4 轮：气泡跟画布一起缩放（字号、内边距、边框、最大宽度都乘 kitU），并且贴着面板底部、放在图标右边；
  // 原来从面板顶部往下挂，面板一矮就盖住左上方的名称（「司美格鲁肽组」只露出「司美格鲁」）
  // 文字可用宽度按面板实际宽度算：面板宽 - 边框 4 - 气泡左缘 x0 - 右侧留白 12 - 气泡内边距和边框 38；
  // 原来固定按 288 排，右栏 x0 更大，「约回升2/3」会顶出面板右边。6 字以内仍优先缩成一行（避免「正常进食速 / 度」孤字）
  const u = kitU();
  const padX = typeof KIT_PAD_X === "number" ? KIT_PAD_X : 60;
  const panelW = (KIT_W - 2 * padX - 24) / 2;
  const fitW = Math.max(160, Math.min(288, Math.floor(panelW - 4 - x0 - 50)));
  const t = kitFit(text || "", fitW, 2, 56, 44);
  return (
    <Animate enter={pop()} at={30} style={{ position: "absolute", left: Math.round(x0 * u), bottom: Math.round(16 * u), background: C.white, border: Math.max(2, Math.round(3 * u)) + "px solid " + color, borderRadius: Math.round(18 * u), padding: Math.round(8 * u) + "px " + Math.round(16 * u) + "px", maxWidth: Math.round((fitW + 38) * u) }}>
      {t.lines.map((s, i) => <div key={i} style={{ fontSize: Math.round(t.size * u), color: C.ink, fontWeight: 800, whiteSpace: "nowrap", lineHeight: 1.2 }}>{s}</div>)}
    </Animate>
  );
}

