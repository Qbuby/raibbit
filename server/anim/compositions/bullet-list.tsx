// 要点卡：一句标题 + 最多四条要点逐条入场。适合「几个要点并列」的分幕。
// props: title 标题（可空）| items 要点（数组，或按换行/分号拆的字符串，最多 4 条）| note 出处（可空）
import { AbsoluteFill, Animate, Composition, fill, registerRoot, slide } from "raea";

const MARK_W = 14; // 要点前的竖条
const GAP = 22;
const RULE_AT = 16; // 标题下那条线：gold 色铺到整行的一成六，其余是浅色底轨

function BulletList(raw) {
  const props = raw || {};
  const u = kitU();
  const px = (n) => Math.round(n * u);

  const items = kitList(props.items, 4, 60);
  // 标题和出处同占一行；都留空就整行（连同下面的线）不出
  const head = kitHeadFit(props.title, props.note, KIT_INNER, 68, 40);
  const hasHead = Boolean(head.title.lines[0] || head.note.lines[0]);
  // 两条以内每条可占两行，三条以上每条一行
  const maxLines = items.length <= 2 ? 2 : 1;
  const rows = items.map((t) => kitFit(t, KIT_INNER - MARK_W - GAP - 8, maxLines, 56, 36));

  return (
    <AbsoluteFill style={{ backgroundColor: KIT.paper, fontFamily: KIT_FACE, color: KIT.pine }}>
      <style>{KIT_CSS}</style>
      <KitDrift u={u}>
        {hasHead ? (
          <>
            <KitHead title={head.title} note={head.note} px={px} />
            {/* fill 会把宽度撑到父容器的 100%，所以外面套一层底轨当「整行」，gold 色只铺 RULE_AT % */}
            <div style={{ marginTop: px(18), height: px(6), borderRadius: px(3), backgroundColor: KIT.paperEdge, overflow: "hidden", flexShrink: 0 }}>
              <Animate enter={fill({ to: RULE_AT, frames: 18 })} at={4} style={{ height: px(6), borderRadius: px(3), backgroundColor: KIT.gold }} />
            </div>
          </>
        ) : null}

        <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: px(GAP), flex: 1, minHeight: 0 }}>
          {rows.map((row, i) => (
            <Animate key={i} enter={slide({ from: "left", distance: 40 })} at={10 + i * 7} style={{ display: "flex", alignItems: "center", gap: px(GAP) }}>
              <div style={{ width: px(MARK_W), height: px(Math.min(44, row.size * 0.8)), borderRadius: px(4), backgroundColor: i === 0 ? KIT.crimson : KIT.gold, flexShrink: 0 }} />
              <div style={{ fontSize: px(row.size), fontWeight: 700, lineHeight: 1.2, color: KIT.pine }}>
                <KitLines fit={row} />
              </div>
            </Animate>
          ))}
        </div>
      </KitDrift>
    </AbsoluteFill>
  );
}

registerRoot(() => (
  <Composition id="raibbit" component={BulletList} width={KIT_W} height={KIT_H} fps={KIT_FPS} durationInFrames={90}
    defaultProps={{ title: "三个要点", items: ["第一条：结论先说", "第二条：给出依据", "第三条：说清边界"], note: "" }}
    calculateMetadata={kitMetadata} />
));
