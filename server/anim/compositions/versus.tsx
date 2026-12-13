// 对比卡：左右两张卡片对照（左实右虚），中间一枚 VS。适合「A 对 B」「之前 / 之后」的分幕。
// props: title 标题（可空）| leftTitle leftValue leftNote | rightTitle rightValue rightNote
//       value 是纯数字时自动滚动计数
import { useMemo } from "react";
import { AbsoluteFill, Animate, Composition, pop, registerRoot, slide, tick } from "raea";

const GAP = 28;

function Card({ side, title, value, note, at, px }) {
  const dark = side === "left";
  const ink = dark ? KIT.paperHi : KIT.pine;
  const soft = dark ? KIT.goldLight : KIT.pineMid;
  const cardW = Math.floor((KIT_INNER - GAP) / 2);
  const inner = cardW - 72;
  const t = kitFit(title, inner, 1, 48, 32);
  const n = kitFit(note, inner, 2, 42, 32);
  const s = kitStr(value, 14);
  const num = Number(s);
  const numeric = s !== "" && Number.isFinite(num);
  const v = kitFit(s, inner, 1, 112, 44);
  const decimals = numeric ? (s.split(".")[1] || "").length : 0;
  const COUNT = useMemo(() => (numeric ? tick({ to: Math.abs(num), frames: 30, digits: decimals }) : null), [num, decimals]);

  return (
    <Animate enter={slide({ from: dark ? "left" : "right", distance: 60 })} at={at}
      style={{ flex: 1, minWidth: 0, boxSizing: "border-box", padding: `${px(34)}px ${px(36)}px`, borderRadius: px(24), backgroundColor: dark ? KIT.pine : KIT.paperHi, borderWidth: dark ? 0 : px(3), borderStyle: "solid", borderColor: KIT.pine, display: "flex", flexDirection: "column", fontFamily: KIT_FACE }}>
      <div style={{ fontSize: px(t.size), fontWeight: 700, lineHeight: 1.1, color: soft, whiteSpace: "nowrap" }}>{t.lines[0]}</div>
      {/* 滚动数字要放在 flex 容器里：放进普通块级容器，raea 的渲染清单会把它的字号记成默认值，质检跟着误报 */}
      <div style={{ display: "flex", alignItems: "baseline", marginTop: px(18) }}>
        {numeric ? (
          <Animate as="span" enter={COUNT} at={at + 8} style={{ fontSize: px(v.size), fontWeight: 900, lineHeight: 1, color: ink, whiteSpace: "nowrap" }} />
        ) : (
          <div style={{ fontSize: px(v.size), fontWeight: 900, lineHeight: 1, color: ink, whiteSpace: "nowrap" }}>{v.lines[0]}</div>
        )}
      </div>
      <div style={{ marginTop: "auto", fontSize: px(n.size), fontWeight: 500, lineHeight: 1.25, color: soft }}>
        <KitLines fit={n} />
      </div>
    </Animate>
  );
}

function Versus(raw) {
  const props = raw || {};
  const u = kitU();
  const px = (n) => Math.round(n * u);
  const title = kitFit(props.title, KIT_INNER, 1, 56, 36);

  return (
    <AbsoluteFill style={{ backgroundColor: KIT.paper, fontFamily: KIT_FACE, color: KIT.pine }}>
      <style>{KIT_CSS}</style>
      <KitDrift u={u}>
        {title.lines[0] ? (
          <div style={{ marginBottom: px(24), flexShrink: 0 }}>
            <KitHead title={title} px={px} />
          </div>
        ) : null}
        <div style={{ display: "flex", gap: px(GAP), flex: 1, minHeight: 0, position: "relative" }}>
          <Card side="left" title={props.leftTitle} value={props.leftValue} note={props.leftNote} at={6} px={px} />
          <Card side="right" title={props.rightTitle} value={props.rightValue} note={props.rightNote} at={10} px={px} />
          <Animate enter={pop()} at={20} style={{ position: "absolute", left: "50%", top: "50%", marginLeft: px(-56), marginTop: px(-56), width: px(112), height: px(112), borderRadius: "50%", backgroundColor: KIT.gold, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <div style={{ fontFamily: KIT_FACE, fontSize: px(52), fontWeight: 900, lineHeight: 1, color: KIT.pine }}>VS</div>
          </Animate>
        </div>
      </KitDrift>
    </AbsoluteFill>
  );
}

registerRoot(() => (
  <Composition id="raibbit" component={Versus} width={KIT_W} height={KIT_H} fps={KIT_FPS} durationInFrames={90}
    defaultProps={{ title: "两组对照", leftTitle: "对照组", leftValue: "45", leftNote: "一句话说明这一组", rightTitle: "实验组", rightValue: "12", rightNote: "一句话说明这一组" }}
    calculateMetadata={kitMetadata} />
));
