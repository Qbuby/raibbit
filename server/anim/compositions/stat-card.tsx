// 数据卡：引导词 + 大数字滚动 + 一句结论 + 可选进度条。适合「一个数字说明一件事」的分幕。
// props: kicker 引导词 | value 数字 | decimals 小数位 | unit 单位 | label 结论
//       bar 进度条 0-100（负数不显示）| note 出处 | accent 数字颜色 pine|crimson | text 非数字主文案
import { useMemo } from "react";
import { AbsoluteFill, Animate, Composition, fill, pop, registerRoot, rise, tick, timeline, sequence, parallel } from "raea";

const ACCENTS = { pine: KIT.pine, crimson: KIT.crimson };

/** 数字连同千分位、小数点大概占几个字符宽 */
function numChars(value, decimals) {
  const s = Math.abs(Math.trunc(value)).toString();
  const seps = Math.floor(Math.max(0, s.length - 1) / 3);
  return s.length + seps + (decimals > 0 ? decimals + 1 : 0) + (value < 0 ? 1 : 0);
}

function StatCard(raw) {
  const props = raw || {};
  const u = kitU();
  const px = (n) => Math.round(n * u);

  // 顶部一行：引导词（前面一竖 gold 色）在左，出处小字靠右。都留空就整行不出
  const head = kitHeadFit(props.kicker, props.note, KIT_INNER - 44 - 16, 52, 36);
  const note = head.note;
  const kicker = head.title;
  const label = kitFit(props.label, KIT_INNER, 2, 60, 40);
  const accent = ACCENTS[props.accent] || KIT.pine;

  // 数字：容忍「73%」「12,345」这类写法——单位栏没填时，数字后面跟着的单位挪过去
  const rawV = String(props.value == null ? "" : props.value).trim();
  const picked = rawV.match(/^(-?[\d,]*\.?\d+)\s*(.*)$/);
  const num = picked ? Number(picked[1].replace(/,/g, "")) : NaN;
  const hasNum = Number.isFinite(num);
  const decimals = Math.min(2, Math.max(0, Math.round(kitNum(props.decimals, 0))));
  const unit = kitStr(props.unit, 6) || (picked ? kitStr(picked[2], 6) : "");
  const text = kitFit(props.text, KIT_INNER, 1, 180, 64);
  // 数字字号：一行放得下「数字 + 单位」为准；结论占两行时让出位置
  const sizeCap = label.lines.length > 1 ? 200 : 260;
  const unitEm = [...unit].reduce((s, ch) => s + kitEmChar(ch), 0);
  const numSize = hasNum
    ? Math.max(96, Math.min(sizeCap, Math.floor((KIT_INNER - 20) / (numChars(num, decimals) * 0.58 + unitEm * 0.34))))
    : text.size;
  const unitSize = Math.round(numSize * 0.34);

  const bar = kitNum(props.bar, -1);
  const barPct = Math.max(0, Math.min(100, bar));

  // 引导词先入，随后数字弹出并滚动，结论和进度条跟上
  const plan = useMemo(() => timeline(
    sequence(
      ["kicker", rise({ distance: 20, frames: 6 })],
      parallel(
        ["number", pop()],
        { part: "label", move: "rise", offset: 10 },
        { part: "bar", move: fill({ to: barPct, frames: 36 }), offset: 4 },
      ),
    ),
  ), [barPct]);
  const COUNT = useMemo(() => tick({ to: Math.abs(num), frames: 36, digits: decimals, separator: "," }), [num, decimals]);
  return (
    <AbsoluteFill style={{ backgroundColor: KIT.paper, fontFamily: KIT_FACE, color: KIT.pine }}>
      <style>{KIT_CSS}</style>
      <KitDrift u={u}>
        {kicker.lines[0] || note.lines[0] ? (
          <div style={{ display: "flex", alignItems: "center", gap: px(16), flexShrink: 0, minHeight: px(30) }}>
            {kicker.lines[0] ? (
              <Animate timeline={plan} part="kicker" style={{ display: "flex", alignItems: "center", gap: px(16), minWidth: 0 }}>
                <div style={{ width: px(10), height: px(30), borderRadius: px(3), backgroundColor: KIT.gold, flexShrink: 0 }} />
                <div style={{ fontSize: px(kicker.size), fontWeight: 700, lineHeight: 1.1, color: KIT.pineMid, whiteSpace: "nowrap" }}>{kicker.lines[0]}</div>
              </Animate>
            ) : null}
            {note.lines[0] ? (
              <Animate enter="fade" at={26} style={{ marginLeft: "auto", paddingLeft: px(24), fontSize: px(note.size), fontWeight: 500, lineHeight: 1.1, color: KIT.metaText, whiteSpace: "nowrap" }}>
                {note.lines[0]}
              </Animate>
            ) : null}
          </div>
        ) : null}

        <div style={{ marginTop: "auto", marginBottom: "auto" }}>
          <Animate timeline={plan} part="number" style={{ display: "flex", alignItems: "baseline", transformOrigin: "0% 50%" }}>
            {hasNum ? (
              <Animate as="span" enter={COUNT} at={6} style={{ fontSize: px(numSize), fontWeight: 900, lineHeight: 1, color: accent, whiteSpace: "nowrap" }} />
            ) : (
              <div style={{ fontSize: px(numSize), fontWeight: 900, lineHeight: 1, color: accent, whiteSpace: "nowrap" }}>{text.lines[0]}</div>
            )}
            {unit ? <div style={{ fontSize: px(unitSize), fontWeight: 900, lineHeight: 1, marginLeft: px(10), color: accent }}>{unit}</div> : null}
          </Animate>
          <Animate timeline={plan} part="label" style={{ marginTop: px(16), fontSize: px(label.size), fontWeight: 700, lineHeight: 1.22, color: KIT.pine }}>
            <KitLines fit={label} />
          </Animate>
        </div>

        {bar >= 0 ? (
          <div style={{ height: px(14), borderRadius: px(7), backgroundColor: KIT.paperEdge, overflow: "hidden", flexShrink: 0 }}>
            <Animate timeline={plan} part="bar" style={{ height: px(14), borderRadius: px(7), backgroundColor: KIT.gold }} />
          </div>
        ) : null}
      </KitDrift>
    </AbsoluteFill>
  );
}

registerRoot(() => (
  <Composition id="raibbit" component={StatCard} width={KIT_W} height={KIT_H} fps={KIT_FPS} durationInFrames={90}
    defaultProps={{ kicker: "关键数据", value: 73, decimals: 0, unit: "%", label: "在这里写一句结论，说清这个数字意味着什么", bar: 73, note: "", accent: "pine" }}
    calculateMetadata={kitMetadata} />
));
