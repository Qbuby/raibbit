// 深色图表面板：折线/柱形趋势 + EEG 波形 + 数据标签。对应参考片「曲线图 + 波形图」内页。
// props: title 标题 | values 折线数值(逗号分隔,0-100) | bars 柱形数值(逗号分隔,0-100) | label 结论 | note 出处
import { useMemo } from "react";
import { AbsoluteFill, Animate, Composition, pop, registerRoot, rise } from "raea";
const D = { bg:"#0C1E1B", panel:"#122C27", line:"#2C5C53", ink:"#EAF2EE", sub:"#A6C6BE", gold:"#E3C887", red:"#F08A7C" };

function nums(v, fb) {
  const a = String(v == null ? "" : v).split(/[,，\s]+/).map(Number).filter((x) => Number.isFinite(x));
  return a.length >= 2 ? a.slice(0, 12).map((x) => Math.max(0, Math.min(100, x))) : fb;
}

function DashChart(raw) {
  const props = raw || {};
  const u = kitU(); const px = (n) => Math.round(n * u);
  const title = kitFit(props.title, KIT_INNER - 120, 1, 52, 40);
  const note = kitFit(props.note, 260, 1, 40, 40);
  const label = kitFit(props.label, KIT_INNER, 2, 46, 40);
  const line = useMemo(() => nums(props.values, [82, 74, 88, 61, 45, 52, 30]), [props.values]);
  const bars = useMemo(() => nums(props.bars, [70, 42, 88, 55]), [props.bars]);
  const W = 600, H = 300;
  // 折线各点坐标按 viewBox 算；SVG 用 100% 宽，容器变窄时整体等比缩放，不会挤出可视区
  const pts = line.map((v, i) => ({ x: 30 + (i * (W - 60)) / (line.length - 1), y: 30 + (1 - v / 100) * (H - 60) }));
  const poly = pts.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(" ");
  // 数据点用百分比定位，跟折线保持一致
  const dotLeft = (x) => ((x / W) * 100).toFixed(2) + "%";
  const dotTop = (y) => ((y / H) * 100).toFixed(2) + "%";

  return (
    <AbsoluteFill style={{ backgroundColor:D.bg, fontFamily:KIT_FACE, color:D.ink }}>
      <style>{KIT_CSS}</style>
      <KitDrift u={u}>
        <div style={{ display:"flex", alignItems:"center", gap:px(16), flexShrink:0 }}>
          {title.lines[0] ? <Animate enter="rise" at={0} style={{ fontSize:px(title.size), fontWeight:800, color:D.sub, whiteSpace:"nowrap" }}>{title.lines[0]}</Animate> : null}
          {note.lines[0] ? <Animate enter="fade" at={20} style={{ marginLeft:"auto", fontSize:px(note.size), color:D.sub, whiteSpace:"nowrap" }}>{note.lines[0]}</Animate> : null}
        </div>
        <div style={{ flex:1, display:"flex", gap:px(20), minHeight:0, marginTop:px(20) }}>
          {/* 左：折线趋势 */}
          <div style={{ flex:"1 1 62%", display:"flex", flexDirection:"column", padding:px(24), borderRadius:px(16), backgroundColor:D.panel, border:"1px solid " + D.line, minWidth:0, minHeight:0 }}>
            <Animate enter="rise" at={8} style={{ fontSize:px(30), color:D.sub, marginBottom:px(10) }}>趋势</Animate>
            <div style={{ position:"relative", width:"100%", flex:"1 1 0", minHeight:0 }}>
              {/* 网格线 */}
              {[0,1,2,3].map((i) => <div key={i} style={{ position:"absolute", left:0, right:0, top: (10 + i * 26.6).toFixed(1) + "%", height:px(1), backgroundColor:D.line }} />)}
              {/* 折线：viewBox 拉伸铺满容器，vectorEffect 让线宽不被拉伸变形；Animate 不能包在 svg 内部，所以外层整体淡入 */}
              <Animate enter="fade" at={12} style={{ position:"absolute", left:0, top:0, right:0, bottom:0 }}>
                <svg viewBox={`0 0 ${W} ${H}`} width="100%" height="100%" preserveAspectRatio="none" style={{ display:"block" }}>
                  <polyline points={poly} fill="none" stroke={D.gold} strokeWidth={px(6)} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                </svg>
              </Animate>
              {/* 数据点：HTML 圆点按百分比定位，与拉伸后的折线同一坐标系 */}
              {pts.map((p, i) => (
                <Animate key={i} enter={pop()} at={14 + i * 5} style={{ position:"absolute", left: ((p.x / W) * 100).toFixed(2) + "%", top: ((p.y / H) * 100).toFixed(2) + "%", width:px(16), height:px(16), marginLeft:px(-8), marginTop:px(-8), borderRadius:px(8), backgroundColor: i === pts.length - 1 ? D.red : D.ink, boxShadow: "0 0 0 " + px(3) + "px " + D.panel }} />
              ))}
            </div>
          </div>
          {/* 中：环形仪表（占比一眼可读） */}
          <div style={{ flex:"0 0 auto", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:px(10), padding:px(20), borderRadius:px(16), backgroundColor:D.panel, border:"1px solid " + D.line }}>
            <Animate enter="fade" at={16}><KitRing size={132} pct={Math.round(line[line.length - 1])} px={px} label="当前" /></Animate>
          </div>
          {/* 右：柱形对照 */}
          <div style={{ flex:"1 1 34%", display:"flex", flexDirection:"column", justifyContent:"flex-end", gap:px(14), padding:px(24), borderRadius:px(16), backgroundColor:D.panel, border:"1px solid " + D.line, minWidth:0 }}>
            <Animate enter="rise" at={10} style={{ fontSize:px(30), color:D.sub }}>分组</Animate>
            <div style={{ display:"flex", alignItems:"flex-end", justifyContent:"space-around", height:px(240), gap:px(10) }}>
              {bars.map((v, i) => <Animate key={i} enter="rise" at={16 + i * 7} style={{ flex:"1 1 0", maxWidth:px(56), height:px(Math.max(8, (v / 100) * 220)), backgroundColor: i === bars.length - 1 ? D.gold : D.line, borderRadius:px(6) + " " + px(6) + " 0 0" }} />)}
            </div>
          </div>
        </div>
        {label.lines[0] ? <Animate enter="rise" at={44} style={{ fontSize:px(label.size), fontWeight:700, color:D.ink, lineHeight:1.28, marginTop:px(14) }}><KitLines fit={label} /></Animate> : null}
        {kitStr(props.stamp, 8) ? <Animate enter={pop()} at={48} style={{ alignSelf:"flex-start", marginTop:px(10) }}><KitStamp text={props.stamp} px={px} rotate={-5} /></Animate> : null}
        <KitDisclaimer text={kitStr(props.disclaimer, 60)} px={px} />
      </KitDrift>
    </AbsoluteFill>
  );
}
registerRoot(() => (<Composition id="raibbit" component={DashChart} width={KIT_W} height={KIT_H} fps={KIT_FPS} durationInFrames={90}
  defaultProps={{ title:"关键趋势", values:"82,74,88,61,45,52,30", bars:"70,42,88,55", label:"趋势说明：数字须来自原文", note:"Nature, 2025" }} calculateMetadata={kitMetadata} />));
