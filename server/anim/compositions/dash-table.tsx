// 深色数据表格：多行逐行显现，关键行朱红高亮。对应参考片的「数据表 + 关键行红框」内页。
// props: title 标题 | headers 表头(逗号分隔) | rows 数据行(每行用 | 或 逗号分隔) | highlight 高亮行序号(从1) | note 出处
import { AbsoluteFill, Animate, Composition, pop, registerRoot, rise } from "raea";
const D = { bg:"#0C1E1B", panel:"#122C27", panelHi:"#173A34", line:"#2C5C53", ink:"#EAF2EE", sub:"#A6C6BE", gold:"#E3C887", red:"#F08A7C", teal:"#6FCFB8" };

function DashTable(raw) {
  const props = raw || {};
  const u = kitU(); const px = (n) => Math.round(n * u);
  const title = kitFit(props.title, KIT_INNER - 120, 1, 52, 40);
  const note = kitFit(props.note, 260, 1, 40, 40);
  // 表头按逗号拆（kitList 只认换行/分号，逗号分隔的表头会被当成一个单元格）
  const headers = String(props.headers || "").split(/[,，|｜]/).map((x) => kitStr(x, 10)).filter(Boolean).slice(0, 4);
  const hdr = headers.length ? headers : ["项目", "数值", "说明"];
  const rows = kitList(props.rows, 6, 80).map((r) => String(r).split(/[|｜]/).map((x) => kitStr(x, 16)).filter(Boolean).slice(0, hdr.length));
  const hi = Math.max(1, Math.round(kitNum(props.highlight, 0)));
  const colW = Math.floor((KIT_INNER - 48) / hdr.length);

  return (
    <AbsoluteFill style={{ backgroundColor:D.bg, fontFamily:KIT_FACE, color:D.ink }}>
      <style>{KIT_CSS}</style>
      <KitDrift u={u}>
        <div style={{ display:"flex", alignItems:"center", gap:px(16), flexShrink:0 }}>
          {title.lines[0] ? <Animate enter="rise" at={0} style={{ fontSize:px(title.size), fontWeight:800, color:D.sub, whiteSpace:"nowrap" }}>{title.lines[0]}</Animate> : null}
          {note.lines[0] ? <Animate enter="fade" at={20} style={{ marginLeft:"auto", fontSize:px(note.size), color:D.sub, whiteSpace:"nowrap" }}>{note.lines[0]}</Animate> : null}
        </div>
        <div style={{ flex:1, display:"flex", flexDirection:"column", justifyContent:"center", gap:px(8), marginTop:px(24), padding:px(22), borderRadius:px(16), backgroundColor:D.panel, border:"1px solid " + D.line, minHeight:0 }}>
          {/* 表头 */}
          <div style={{ display:"flex", gap:px(8), paddingBottom:px(12), borderBottom:"1px solid " + D.line }}>
            {hdr.map((h, i) => <div key={i} style={{ flex:"1 1 0", minWidth:0, fontSize:px(32), fontWeight:800, color:D.gold, whiteSpace:"nowrap" }}>{h}</div>)}
          </div>
          {rows.map((cells, ri) => {
            const on = ri + 1 === hi;
            return (
              <Animate key={ri} enter="rise" at={12 + ri * 7} style={{ display:"flex", gap:px(8), padding:px(14), borderRadius:px(10), backgroundColor: on ? D.panelHi : "transparent", border: on ? "1px solid " + D.red : "1px solid transparent", minWidth:0 }}>
                {cells.map((c, ci) => {
                  const fit = kitFit(c, colW - 20, 1, 40, 40);
                  return (
                    <div key={ci} style={{ flex:"1 1 0", minWidth:0, display:"flex", alignItems:"center", gap:px(10), fontSize:px(fit.size), fontWeight: ci === 1 ? 800 : 600, color: on && ci === 1 ? D.red : (ci === 0 ? D.sub : D.ink), whiteSpace:"nowrap" }}>
                      {ci === 0 ? <div style={{ width:px(12), height:px(12), borderRadius:px(6), backgroundColor: on ? D.red : D.teal, flexShrink:0 }} /> : null}
                      <span style={{ overflow:"hidden", textOverflow:"ellipsis" }}>{fit.lines[0]}</span>
                    </div>
                  );
                })}
              </Animate>
            );
          })}
        </div>
        {kitStr(props.stamp, 8) ? <Animate enter={pop()} at={44} style={{ alignSelf:"flex-start", marginTop:px(10) }}><KitStamp text={props.stamp} px={px} rotate={-5} /></Animate> : null}
        <KitDisclaimer text={kitStr(props.disclaimer, 60)} px={px} />
      </KitDrift>
    </AbsoluteFill>
  );
}
registerRoot(() => (<Composition id="raibbit" component={DashTable} width={KIT_W} height={KIT_H} fps={KIT_FPS} durationInFrames={90}
  defaultProps={{ title:"关键数据", headers:"项目,数值,说明", rows:"样本量|69例|已入组\n随访|365天|观察期\n阶段|临床前|未获批", highlight:2, note:"Nature, 2025" }} calculateMetadata={kitMetadata} />));
