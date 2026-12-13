// 深色对照面板：左右两组对照卡逐栏滑入，中间 VS。对应参考片「3 项 vs 1 项 / 有创 vs 无创」。
// props: title 标题 | leftTitle/leftValue/leftNote | rightTitle/rightValue/rightNote | note 出处
import { AbsoluteFill, Animate, Composition, pop, registerRoot, slide } from "raea";
const D = { bg:"#0C1E1B", panel:"#122C27", line:"#2C5C53", ink:"#EAF2EE", sub:"#A6C6BE", gold:"#E3C887", red:"#F08A7C", teal:"#6FCFB8" };

function Card({ side, title, value, note, px }) {
  const v = kitFit(value || "—", 380, 1, 96, 40);
  const t = kitFit(title || (side === "left" ? "对照组" : "实验组"), 380, 1, 44, 40);
  const n = kitFit(note, 380, 2, 40, 40);
  return (
    <Animate enter={slide({ from: side === "left" ? "left" : "right", distance: 44 })} at={side === "left" ? 8 : 16}
      style={{ flex: "1 1 46%", display:"flex", flexDirection:"column", justifyContent:"center", gap: px(14),
        padding: px(28), borderRadius: px(16), backgroundColor: D.panel, border:"1px solid " + D.line, minWidth: 0 }}>
      <div style={{ display:"flex", alignItems:"center", gap: px(12), minWidth:0 }}>
        {side === "left" ? <KitHelix w={110} h={64} phase={0.1} px={px} color={D.teal} /> : null}
        <div style={{ fontSize: px(t.size), fontWeight: 800, color: D.sub, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{t.lines[0]}</div>
      </div>
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap: px(14), minWidth:0 }}>
        <div style={{ fontSize: px(v.size), fontWeight: 900, color: side === "left" ? D.gold : D.ink, whiteSpace:"nowrap", lineHeight:1.05 }}>{v.lines[0]}</div>
        {side === "right" ? <KitRing size={92} pct={Math.min(100, Math.max(8, Math.round(Number(String(value||"").replace(/[^d.]/g,"")) || 60)))} px={px} /> : null}
      </div>
      {n.lines[0] ? <div style={{ fontSize: px(n.size), color: D.sub, lineHeight:1.3 }}><KitLines fit={n} /></div> : null}
    </Animate>
  );
}

function DashCompare(raw) {
  const props = raw || {};
  const u = kitU(); const px = (n) => Math.round(n * u);
  const title = kitFit(props.title, KIT_INNER - 120, 1, 52, 40);
  const note = kitFit(props.note, 260, 1, 40, 40);
  return (
    <AbsoluteFill style={{ backgroundColor:D.bg, fontFamily:KIT_FACE, color:D.ink }}>
      <style>{KIT_CSS}</style>
      <KitDrift u={u}>
        <div style={{ display:"flex", alignItems:"center", gap: px(16), flexShrink:0 }}>
          {title.lines[0] ? <Animate enter="rise" at={0} style={{ fontSize:px(title.size), fontWeight:800, color:D.sub, whiteSpace:"nowrap" }}>{title.lines[0]}</Animate> : null}
          {note.lines[0] ? <Animate enter="fade" at={20} style={{ marginLeft:"auto", fontSize:px(note.size), color:D.sub, whiteSpace:"nowrap" }}>{note.lines[0]}</Animate> : null}
        </div>
        <div style={{ display:"flex", alignItems:"stretch", gap: px(12), flex:1, minHeight:0, marginTop:px(24) }}>
          <Card side="left" title={props.leftTitle} value={props.leftValue} note={props.leftNote} px={px} />
          <div style={{ flex:"0 0 auto", display:"flex", alignItems:"center", justifyContent:"center", width:px(60) }}>
            <Animate enter={pop()} at={26} style={{ fontSize:px(38), fontWeight:900, color:D.red }}>VS</Animate>
          </div>
          <Card side="right" title={props.rightTitle} value={props.rightValue} note={props.rightNote} px={px} />
        </div>
        {kitStr(props.stamp, 8) ? <Animate enter={pop()} at={38} style={{ alignSelf:"flex-start", marginTop:px(12) }}><KitStamp text={props.stamp} px={px} rotate={-5} /></Animate> : null}
        <KitDisclaimer text={kitStr(props.disclaimer, 60)} px={px} />
      </KitDrift>
    </AbsoluteFill>
  );
}
registerRoot(() => (<Composition id="raibbit" component={DashCompare} width={KIT_W} height={KIT_H} fps={KIT_FPS} durationInFrames={90}
  defaultProps={{ title:"两组对照", leftTitle:"对照组", leftValue:"45", leftNote:"一句话说明", rightTitle:"实验组", rightValue:"12", rightNote:"一句话说明", note:"Nature, 2025" }} calculateMetadata={kitMetadata} />));
