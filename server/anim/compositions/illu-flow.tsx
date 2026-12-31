// 彩色流程时间线：编号节点①②③ + 阶段标签，对齐参考片「STEP 01/02/03 逐条落下」。
// props: title 标题 | steps 每行一步「名称|说明」| note 出处
import { AbsoluteFill, Animate, Composition, pop, registerRoot, rise, slide } from "raea";
const C = { paper:"#F5EFD9", ink:"#17372C", sub:"#4E6A5F", gold:"#E8B84B", red:"#B23A2E", teal:"#2E8B76", mint:"#DDF3EC", pink:"#FBE3E4", white:"#FFFFFF" };
function Step({ line, i, px }) {
  const raw = String(line || "");
  // 兼容「名称:说明」：没有竖线时只按第一个冒号切
  const ci = /[|｜]/.test(raw) ? -1 : raw.search(/[:：]/);
  const parts = ci > 0 ? [raw.slice(0, ci), raw.slice(ci + 1)] : raw.split(/[|｜]/);
  const name = kitStr(parts[0], 10) || `第${i + 1}步`;
  const desc = kitStr(parts.slice(1).join("|"), 34);
  const d = kitFit(desc, 620, 2, 46, 40);
  const tone = i % 2 ? C.pink : C.mint;
  return (
    <Animate enter={slide({ from: "left", distance: 40 })} at={8 + i * 9}
      style={{ display:"flex", alignItems:"center", gap:px(18), background:tone, border:"3px solid "+C.ink, borderRadius:22, padding:px(16)+"px "+px(22)+"px", minHeight:0 }}>
      <div style={{ flex:"0 0 auto", width:px(72), height:px(72), borderRadius:"50%", background:C.ink, color:C.white, fontSize:px(44), fontWeight:900, display:"flex", alignItems:"center", justifyContent:"center" }}>{i + 1}</div>
      <div style={{ flex:"0 0 auto", minWidth:px(150), fontSize:px(48), fontWeight:800, color:C.teal }}>{name}</div>
      <div style={{ flex:1, minWidth:0, fontSize:px(d.size), color:C.ink, fontWeight:700, lineHeight:1.25 }}>{d.lines.map((s,k)=><div key={k}>{s}</div>)}</div>
    </Animate>
  );
}
function IlluFlow(raw) {
  const props = raw || {}; const px = (n) => Math.round(n * kitU());
  const title = kitFit(props.title || "研究走到哪一步", 900, 1, 54, 42);
  // 出处一行放下：先缩字号，仍放不下就在词边界截断加「…」（不切半个拉丁词）
  const note = kitFit(props.note || "本文为科技前沿资讯科普，不构成医疗建议", 880, 1, 40, 34);
  const steps = String(props.steps || "").split(/\n+/).map((s) => s.trim()).filter(Boolean).slice(0, 4);
  const list = steps.length ? steps : ["细胞实验|请输入阶段说明", "动物验证|请输入阶段说明"];
  return (
    <AbsoluteFill style={{ backgroundColor:C.paper, fontFamily:KIT_FACE, color:C.ink }}>
      <style>{KIT_CSS}</style>
      <KitDrift u={kitU()}>
        <Animate enter="rise" at={0} style={{ fontSize:px(title.size), fontWeight:800, color:C.ink, textAlign:"center", marginBottom:px(22) }}>{title.lines[0]}</Animate>
        <div style={{ display:"flex", flexDirection:"column", gap:px(14), flex:1, minHeight:0, justifyContent:"center" }}>
          {list.map((ln,i)=><Step key={i} line={ln} i={i} px={px} />)}
        </div>
        <div style={{ alignSelf:"center", background:C.ink, borderRadius:999, padding:px(8)+"px "+px(28)+"px", marginTop:px(12) }}>
          <div style={{ fontSize:px(note.size), color:C.white, fontWeight:700, whiteSpace:"nowrap" }}>{note.lines[0]}</div>
        </div>
      </KitDrift>
    </AbsoluteFill>
  );
}
registerRoot(() => (<Composition id="raibbit" component={IlluFlow} width={KIT_W} height={KIT_H} fps={KIT_FPS} durationInFrames={90}
  defaultProps={{ title:"研究走到哪一步", steps:"细胞实验|请输入阶段说明\n动物验证|请输入阶段说明", note:"本文为科技前沿资讯科普，不构成医疗建议" }} calculateMetadata={kitMetadata} />));
