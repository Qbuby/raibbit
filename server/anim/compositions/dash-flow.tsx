// 深色流程面板：一条横线上依次点亮的节点 + 每步一句话。对应参考片「10 → 15 年 / 起步→验证→推广」。
// props: title 标题 | steps 步骤(每行一步,2-4步,格式 名称:说明) | note 出处
import { AbsoluteFill, Animate, Composition, fill, pop, registerRoot, rise } from "raea";
const D = { bg:"#0C1E1B", panel:"#122C27", line:"#2C5C53", ink:"#EAF2EE", sub:"#A6C6BE", gold:"#E3C887", red:"#F08A7C", teal:"#6FCFB8" };

function DashFlow(raw) {
  const props = raw || {};
  const u = kitU(); const px = (n) => Math.round(n * u);
  const title = kitFit(props.title, KIT_INNER - 140, 1, 52, 40);
  const note = kitFit(props.note, 260, 1, 40, 40);
  const steps = kitList(props.steps, 4, 60).map((s) => {
    const at = String(s).search(/[:：]/);
    return at < 0 ? { k: kitStr(s, 10), d: "" } : { k: kitStr(String(s).slice(0, at), 10), d: kitStr(String(s).slice(at + 1), 48) };
  });
  while (steps.length < 2) steps.push({ k: "步骤", d: "" });
  const cardW = Math.floor((KIT_INNER - (steps.length - 1) * 18) / steps.length);

  return (
    <AbsoluteFill style={{ backgroundColor:D.bg, fontFamily:KIT_FACE, color:D.ink }}>
      <style>{KIT_CSS}</style>
      <KitDrift u={u}>
        <div style={{ display:"flex", alignItems:"center", gap:px(16), flexShrink:0 }}>
          {title.lines[0] ? <Animate enter="rise" at={0} style={{ fontSize:px(title.size), fontWeight:800, color:D.sub, whiteSpace:"nowrap" }}>{title.lines[0]}</Animate> : null}
          {note.lines[0] ? <Animate enter="fade" at={20} style={{ marginLeft:"auto", fontSize:px(note.size), color:D.sub, whiteSpace:"nowrap" }}>{note.lines[0]}</Animate> : null}
        </div>
        <div style={{ position:"relative", flex:1, display:"flex", alignItems:"center", justifyContent:"space-between", gap:px(18), marginTop:px(30) }}>
          {/* 底轨 */}
          <div style={{ position:"absolute", left:0, right:0, top:"50%", height:px(8), marginTop:px(-4), backgroundColor:D.panelHi, borderRadius:px(4) }} />
          <Animate enter={fill({ to:100, frames:60 })} at={8} style={{ position:"absolute", left:0, top:"50%", height:px(8), marginTop:px(-4), backgroundColor:D.gold, borderRadius:px(4) }} />
          {steps.map((s, i) => {
            const desc = kitFit(s.d, cardW - 24, 3, 40, 40);
            return (
              <div key={i} style={{ position:"relative", flex:"1 1 0", minWidth:0, display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:px(14) }}>
                <Animate enter={pop()} at={12 + i * 14} style={{ width:px(58), height:px(58), borderRadius:px(29), border: Math.max(2,px(4))+"px solid " + (i === steps.length - 1 ? D.red : D.gold), backgroundColor: D.panel, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                  <div style={{ fontSize:px(30), fontWeight:900, color: i === steps.length - 1 ? D.red : D.gold }}>{i + 1}</div>
                </Animate>
                <Animate enter="rise" at={18 + i * 14} style={{ display:"flex", flexDirection:"column", gap:px(8), alignItems:"center", width:"100%" }}>
                  <div style={{ fontSize:px(42), fontWeight:800, color:D.ink, whiteSpace:"nowrap" }}>{s.k}</div>
                  {desc.lines[0] ? <div style={{ fontSize:px(desc.size), color:D.sub, lineHeight:1.3, textAlign:"center" }}><KitLines fit={desc} /></div> : null}
                </Animate>
              </div>
            );
          })}
        </div>
        {kitStr(props.stamp, 8) ? <Animate enter={pop()} at={44} style={{ alignSelf:"flex-start", marginTop:px(12) }}><KitStamp text={props.stamp} px={px} rotate={-5} /></Animate> : null}
        <KitDisclaimer text={kitStr(props.disclaimer, 60)} px={px} />
      </KitDrift>
    </AbsoluteFill>
  );
}
registerRoot(() => (<Composition id="raibbit" component={DashFlow} width={KIT_W} height={KIT_H} fps={KIT_FPS} durationInFrames={90}
  defaultProps={{ title:"三个阶段", steps:"起步:先做小样本\n验证:重复实验\n推广:扩大范围", note:"Nature, 2025" }} calculateMetadata={kitMetadata} />));
