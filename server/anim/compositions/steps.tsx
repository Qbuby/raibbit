// 流程卡：一条横线上依次亮起的节点，每个节点下配一句话。适合「分几步 / 几个阶段」的分幕。
// props: title 标题（可空）| steps 步骤（数组，或按换行/分号拆的字符串，2-4 步）| note 出处
import { AbsoluteFill, Animate, Composition, pop, registerRoot, rise } from "raea";

const TRACK_INSET = 12; // 横线两端比文字区收一点，节点圆点才不出界
const TRACK_TOP = "30%"; // 横线在内容区的位置：上方留给推近时的位移，下方放步骤文字

function Steps(raw) {
  const props = raw || {};
  const u = kitU();
  const px = (n) => Math.round(n * u);

  const steps = kitList(props.steps, 4, 24).slice(0, 4);
  while (steps.length < 2) steps.push(""); // 不足两步时补空位，保证横线上至少两个节点
  const n = steps.length;
  const head = kitHeadFit(props.title, props.note, KIT_INNER, 56, 36);
  const colW = (KIT_INNER - TRACK_INSET * 2) / n;
  const rows = steps.map((t) => kitFit(t, colW - 16, 2, 52, 36));

  return (
    <AbsoluteFill style={{ backgroundColor: KIT.paper, fontFamily: KIT_FACE, color: KIT.pine }}>
      <style>{KIT_CSS}</style>
      <KitDrift u={u}>
        {head.title.lines[0] || head.note.lines[0] ? <KitHead title={head.title} note={head.note} px={px} /> : null}

        <div style={{ position: "relative", flex: 1, minHeight: 0, marginTop: px(20) }}>
          {/* 横线：底轨常驻，进度条从左铺到右 */}
          <div style={{ position: "absolute", left: px(TRACK_INSET), right: px(TRACK_INSET), top: TRACK_TOP, height: px(6), borderRadius: px(3), backgroundColor: KIT.paperEdge, overflow: "hidden" }}>
            <Animate enter="fill" at={8} style={{ height: px(6), borderRadius: px(3), backgroundColor: KIT.pine }} />
          </div>
          {rows.map((row, i) => (
            <div key={i} style={{ position: "absolute", left: px(TRACK_INSET + colW * i), top: 0, width: px(colW), height: "100%" }}>
              <Animate enter={pop()} at={10 + i * 9} style={{ position: "absolute", left: "50%", top: TRACK_TOP, marginLeft: px(-19), marginTop: px(-19), width: px(38), height: px(38), borderRadius: "50%", backgroundColor: i === n - 1 ? KIT.crimson : KIT.gold, borderWidth: px(6), borderStyle: "solid", borderColor: KIT.paper, boxSizing: "border-box" }} />
              <Animate enter="rise" at={16 + i * 9} style={{ position: "absolute", left: px(8), right: px(8), top: `calc(${TRACK_TOP} + ${px(46)}px)`, textAlign: "center", fontSize: px(row.size), fontWeight: 700, lineHeight: 1.2, color: KIT.pine }}>
                <KitLines fit={row} />
              </Animate>
            </div>
          ))}
        </div>
      </KitDrift>
    </AbsoluteFill>
  );
}

registerRoot(() => (
  <Composition id="raibbit" component={Steps} width={KIT_W} height={KIT_H} fps={KIT_FPS} durationInFrames={90}
    defaultProps={{ title: "三个阶段", steps: ["起步：先做小样本", "验证：重复实验", "推广：扩大范围"], note: "" }}
    calculateMetadata={kitMetadata} />
));
