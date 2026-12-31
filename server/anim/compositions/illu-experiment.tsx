// 彩色扁插画·实验场景：薄荷绿/淡粉双面板，锥形瓶/人物/对话气泡。对齐参考片(46)的彩色插画路线。
// props: title 卡片小标题 | leftTitle/leftNote 左场景 | rightTitle/rightNote 右场景 | note 出处
import { AbsoluteFill, Animate, Composition, pop, registerRoot, rise, slide } from "raea";
const C = {
  paper: "#F5EFD9", mint: "#DDF3EC", mintLine: "#8FC7B6", pink: "#FBE3E4", pinkLine: "#E7A7AB",
  ink: "#17372C", sub: "#4E6A5F", gold: "#E8B84B", red: "#B23A2E", white: "#FFFFFF", teal: "#2E8B76"
};

function Flask({ x, y, color }) {
  return (
    <svg x={x} y={y} width={Math.round(120 * kitU())} height={Math.round(150 * kitU())} viewBox="0 0 120 150">
      <path d="M45 12 L75 12 L75 55 L104 122 Q108 138 90 138 L30 138 Q12 138 16 122 L45 55 Z" fill={color} stroke={C.ink} strokeWidth="5" />
      <path d="M45 12 L75 12" stroke={C.ink} strokeWidth="8" strokeLinecap="round" />
      <path d="M28 105 L92 105" stroke={C.white} strokeWidth="4" opacity="0.7" />
      <circle cx="52" cy="118" r="6" fill={C.white} opacity="0.8" />
      <circle cx="70" cy="124" r="4" fill={C.white} opacity="0.8" />
    </svg>
  );
}
function Person({ x, y, coat }) {
  return (
    <svg x={x} y={y} width={Math.round(150 * kitU())} height={Math.round(170 * kitU())} viewBox="0 0 150 170">
      <circle cx="75" cy="45" r="34" fill="#F2C9A0" stroke={C.ink} strokeWidth="5" />
      <path d="M41 40 Q75 4 109 40 L109 30 Q75 -6 41 30 Z" fill={C.ink} />
      <circle cx="63" cy="46" r="4" fill={C.ink} /><circle cx="87" cy="46" r="4" fill={C.ink} />
      <path d="M66 62 Q75 70 84 62" stroke={C.red} strokeWidth="4" fill="none" strokeLinecap="round" />
      <path d="M25 170 Q25 96 75 96 Q125 96 125 170 Z" fill={coat} stroke={C.ink} strokeWidth="5" />
    </svg>
  );
}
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

function IlluExperiment(raw) {
  const props = raw || {};
  const px = (n) => Math.round(n * kitU());
  const title = kitFit(props.title || "实验对照", 900, 1, 52, 40);
  // 出处一行放下：先缩字号，仍放不下就在词边界截断加「…」（不切半个拉丁词）
  const note = kitFit(props.note || "本文为科技前沿资讯科普，不构成医疗建议", 880, 1, 40, 34);
  return (
    <AbsoluteFill style={{ backgroundColor: C.paper, fontFamily: KIT_FACE, color: C.ink }}>
      <style>{KIT_CSS}</style>
      <KitDrift u={kitU()}>
        <Animate enter="rise" at={0} style={{ fontSize: px(title.size), fontWeight: 800, color: C.ink, textAlign: "center", marginBottom: px(20) }}>{title.lines[0]}</Animate>
        <div style={{ display: "flex", gap: px(24), flex: 1, minHeight: 0 }}>
          <Animate enter={slide({ from: "left", distance: 44 })} at={8} style={{ flex: 1, background: C.mint, border: "2px solid " + C.mintLine, borderRadius: 24, padding: px(24), position: "relative", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
            <div style={{ fontSize: px(38), fontWeight: 800, color: C.teal, marginBottom: px(8) }}>{kitStr(props.leftTitle, 12)}</div>
            <Flask x={px(20)} y={px(10)} color={C.mintLine} />
            <Bubble x0={150} text={props.leftNote} color={C.teal} />
          </Animate>
          <Animate enter={slide({ from: "right", distance: 44 })} at={16} style={{ flex: 1, background: C.pink, border: "2px solid " + C.pinkLine, borderRadius: 24, padding: px(24), position: "relative", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
            <div style={{ fontSize: px(38), fontWeight: 800, color: C.red, marginBottom: px(8) }}>{kitStr(props.rightTitle, 12)}</div>
            <Person x={px(30)} y={px(6)} coat={C.teal} />
            <Bubble x0={180} text={props.rightNote} color={C.red} />
          </Animate>
        </div>
        <div style={{ alignSelf: "center", background: C.ink, borderRadius: 999, padding: px(8) + "px " + px(28) + "px", marginTop: px(10) }}>
          <div style={{ fontSize: px(note.size), color: C.white, fontWeight: 700, whiteSpace: "nowrap" }}>{note.lines[0]}</div>
        </div>
      </KitDrift>
    </AbsoluteFill>
  );
}
registerRoot(() => (<Composition id="raibbit" component={IlluExperiment} width={KIT_W} height={KIT_H} fps={KIT_FPS} durationInFrames={90}
  defaultProps={{ title: "实验两组对照", leftTitle: "对照组", leftNote: "正常吃", rightTitle: "实验组", rightNote: "信号连大脑", note: "本文为科技前沿资讯科普，不构成医疗建议" }} calculateMetadata={kitMetadata} />));
