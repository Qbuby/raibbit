// 深色数据仪表盘：大数字滚动 + 结论 + 进度 + 右侧数据表。对应参考片的「365 天 / 69 例 / $35,400」面板。
// props: kicker 引导词 | value 数字 | decimals 小数位 | unit 单位 | label 结论 | bar 进度0-100
//        note 出处 | rows 侧栏数据(每行一条 名称:值) | accent 数字色 pine|crimson
import { useMemo } from "react";
import { AbsoluteFill, Animate, Composition, fill, pop, registerRoot, rise, tick } from "raea";

// 深色科研面板配色（与宣纸内页并置时的深色卡片一致）；金色/红色只做亮字，深底上对比度足够
const D = {
  bg: "#0C1E1B", panel: "#122C27", panelHi: "#173A34", line: "#2C5C53",
  ink: "#EAF2EE", sub: "#A6C6BE", gold: "#E3C887", red: "#F08A7C"
};
const ACCENTS = { pine: D.ink, crimson: D.red };

function numChars(value, decimals) {
  const s = Math.abs(Math.trunc(value)).toString();
  return s.length + Math.floor(Math.max(0, s.length - 1) / 3) + (decimals > 0 ? decimals + 1 : 0) + (value < 0 ? 1 : 0);
}

function DashMetric(raw) {
  const props = raw || {};
  const u = kitU();
  const px = (n) => Math.round(n * u);

  const kicker = kitFit(props.kicker, KIT_INNER * 0.6, 1, 48, 40);
  const note = kitFit(props.note, KIT_INNER * 0.34, 1, 40, 40);
  const label = kitFit(props.label, KIT_INNER * (kitNum(props.bar, -1) >= 0 ? 0.34 : 0.53), 2, 46, 40);
  const rows = kitList(props.rows, 4, 22).map((r) => {
    const at = String(r).search(/[:：=]/);
    return at < 0 ? { k: "", v: kitStr(r, 22) } : { k: kitStr(String(r).slice(0, at), 12), v: kitStr(String(r).slice(at + 1), 12) };
  });

  const rawV = String(props.value == null ? "" : props.value).trim();
  const picked = rawV.match(/^(-?[\d,]*\.?\d+)\s*(.*)$/);
  const num = picked ? Number(picked[1].replace(/,/g, "")) : NaN;
  const hasNum = Number.isFinite(num);
  const decimals = Math.min(2, Math.max(0, Math.round(kitNum(props.decimals, 0))));
  const unit = kitStr(props.unit, 6) || (picked ? kitStr(picked[2], 6) : "");
  const accent = ACCENTS[props.accent] || D.ink;
  // 有环形仪表时数字区只占左面板的六成宽
  const hasRing = kitNum(props.bar, -1) >= 0;
  const numRoom = KIT_INNER * (hasRing ? 0.32 : 0.53);
  const numSize = hasNum
    ? Math.max(96, Math.min(hasRing ? 170 : 230, Math.floor(numRoom / (numChars(num, decimals) * 0.6 + Math.max(1, [...unit].length) * 0.34))))
    : 120;
  const COUNT = useMemo(() => tick({ to: Math.abs(num), frames: 36, digits: decimals, separator: "," }), [num, decimals]);
  const bar = kitNum(props.bar, -1);
  const barPct = Math.max(0, Math.min(100, bar));

  return (
    <AbsoluteFill style={{ backgroundColor: D.bg, fontFamily: KIT_FACE, color: D.ink }}>
      <style>{KIT_CSS}</style>
      <KitDrift u={u}>
        <div style={{ display: "flex", alignItems: "center", gap: px(16), flexShrink: 0, minHeight: px(30) }}>
          {kicker.lines[0] ? (
            <Animate enter="rise" at={0} style={{ display: "flex", alignItems: "center", gap: px(16), minWidth: 0 }}>
              <div style={{ width: px(10), height: px(30), borderRadius: px(3), backgroundColor: D.gold, flexShrink: 0 }} />
              <div style={{ fontSize: px(kicker.size), fontWeight: 800, lineHeight: 1.1, color: D.sub, whiteSpace: "nowrap" }}>{kicker.lines[0]}</div>
            </Animate>
          ) : null}
          {note.lines[0] ? (
            <Animate enter="fade" at={22} style={{ marginLeft: "auto", paddingLeft: px(20), fontSize: px(note.size), lineHeight: 1.1, color: D.sub, whiteSpace: "nowrap" }}>{note.lines[0]}</Animate>
          ) : null}
        </div>

        <div style={{ display: "flex", gap: px(26), flex: 1, minHeight: 0, marginTop: px(22) }}>
          {/* 左：主数字面板（文字列 + 图形列，图形不压字） */}
          <div style={{ flex: "1 1 54%", display: "flex", flexDirection: "column", justifyContent: "center", gap: px(18), padding: px(26), borderRadius: px(16), backgroundColor: D.panel, border: "1px solid " + D.line, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: px(18), minWidth: 0 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: px(12), minWidth: 0, flex: "1 1 auto" }}>
                <Animate enter={pop()} at={8} style={{ display: "flex", alignItems: "baseline", transformOrigin: "0% 60%" }}>
                  {hasNum ? <Animate as="span" enter={COUNT} at={8} style={{ fontSize: px(numSize), fontWeight: 900, lineHeight: 1, color: accent, whiteSpace: "nowrap" }} /> : <div style={{ fontSize: px(numSize), fontWeight: 900, color: accent }}>{kitStr(props.text, 8)}</div>}
                  {unit ? <div style={{ fontSize: px(Math.round(numSize * 0.32)), fontWeight: 800, marginLeft: px(10), color: accent }}>{unit}</div> : null}
                </Animate>
                {label.lines[0] ? (
                  <Animate enter="rise" at={26} style={{ fontSize: px(label.size), fontWeight: 700, lineHeight: 1.28, color: D.ink }}>
                    <KitLines fit={label} />
                  </Animate>
                ) : null}
              </div>
              {/* 图形列：环形仪表在上、双螺旋在下，都不压文字 */}
              {hasRing ? (
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: px(10), flexShrink: 0 }}>
                  <Animate enter="fade" at={20}><KitRing size={148} pct={barPct} px={px} /></Animate>
                  <Animate enter="fade" at={28} style={{ opacity: 0.55 }}><KitHelix w={150} h={92} phase={0.15} px={px} /></Animate>
                </div>
              ) : null}
            </div>
            {bar >= 0 ? (
              <div style={{ height: px(12), borderRadius: px(6), backgroundColor: D.panelHi, overflow: "hidden", flexShrink: 0 }}>
                <Animate enter={fill({ to: barPct, frames: 36 })} at={30} style={{ height: px(12), borderRadius: px(6), backgroundColor: D.gold }} />
              </div>
            ) : null}
            {kitStr(props.stamp, 8) ? (
              <Animate enter={pop()} at={40} style={{ alignSelf: "flex-start", marginTop: px(4) }}>
                <KitStamp text={props.stamp} px={px} rotate={-5} />
              </Animate>
            ) : null}
          </div>
          {/* 右：侧栏数据表 */}
          <div style={{ flex: "1 1 40%", display: "flex", flexDirection: "column", gap: px(12), padding: px(22), borderRadius: px(16), backgroundColor: D.panel, border: "1px solid " + D.line, minWidth: 0 }}>
            {rows.length ? rows.map((r, i) => (
              <Animate key={i} enter="slide" at={18 + i * 8} style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: px(12), paddingBottom: px(10), borderBottom: "1px solid " + D.line, minWidth: 0 }}>
                <div style={{ fontSize: px(34), color: D.sub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.k}</div>
                <div style={{ fontSize: px(44), fontWeight: 800, color: i === 0 ? D.gold : D.ink, whiteSpace: "nowrap" }}>{r.v}</div>
              </Animate>
            )) : <div style={{ fontSize: px(36), color: D.sub }}>　</div>}
          </div>
        </div>
        <KitDisclaimer text={kitStr(props.disclaimer, 60)} px={px} />
      </KitDrift>
    </AbsoluteFill>
  );
}

registerRoot(() => (
  <Composition id="raibbit" component={DashMetric} width={KIT_W} height={KIT_H} fps={KIT_FPS} durationInFrames={90}
    defaultProps={{ kicker: "关键数据", value: 365, decimals: 0, unit: "天", label: "在这里写一句结论", bar: 72, note: "Nature, 2025", rows: "样本:69例\n阶段:临床前\n来源:论文", accent: "pine", stamp: "未获批", disclaimer: "本文为科技前沿资讯科普，不构成医疗建议" }}
    calculateMetadata={kitMetadata} />
));
