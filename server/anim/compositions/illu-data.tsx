// 彩色数据卡·图文映射：把正文里的关键数字翻译成 2-3 张彩色对比卡（对齐参考片(46)P3 的 -9.6%/-23.6%/饱感一样）。
// 铁律：卡片上的数字必须来自正文 props，禁止主题漂移。
// props: title 卡组标题 | cards 每行一张「标签|数值|说明」| note 出处
import { AbsoluteFill, Animate, Composition, pop, registerRoot, rise, slide } from "raea";
const C = {
  paper: "#F5EFD9", ink: "#17372C", sub: "#4E6A5F", gold: "#E8B84B", red: "#B23A2E",
  teal: "#2E8B76", mint: "#DDF3EC", pink: "#FBE3E4", blue: "#DCEBF3", white: "#FFFFFF"
};
// 第 4 轮：数值和说明按卡片数量算可用宽度（3 张卡时每张内宽只剩约 250，原来固定按 300 排会出框；1~2 张卡时又白白挤成两行）
function cardFitW(n) {
  const padX = typeof KIT_PAD_X === "number" ? KIT_PAD_X : 60;
  const k = Math.max(1, n || 1);
  return Math.max(200, Math.min(560, Math.floor((KIT_W - 2 * padX - 20 * (k - 1)) / k) - 50));
}
function DataCard({ line, i, px, fitW = 300 }) {
  const parts = String(line || "").split(/[|｜]/);
  const label = kitStr(parts[0], 12) || `要点${i + 1}`;
  const value = kitStr(parts[1], 14) || "—";
  const desc = kitStr(parts.slice(2).join("|"), 30);
  const tone = [C.mint, C.pink, C.blue][i % 3];
  const v = kitFit(value, fitW, 1, 92, 56);
  const d = kitFit(desc, fitW, 2, 44, 40);
  return (
    <Animate enter={slide({ from: "bottom", distance: 40 })} at={10 + i * 10}
      style={{ flex: "1 1 0", minWidth: 0, background: tone, border: "3px solid " + C.ink, borderRadius: 22, padding: px(22), display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", gap: px(10) }}>
      <div style={{ fontSize: px(42), fontWeight: 800, color: C.sub, textAlign: "center" }}>{label}</div>
      <div style={{ fontSize: px(v.size), fontWeight: 900, color: C.red, lineHeight: 1.0 }}>{v.lines[0]}</div>
      {d.lines[0] ? <div style={{ fontSize: px(d.size), color: C.ink, fontWeight: 700, textAlign: "center" }}>{d.lines.map((s, k) => <div key={k}>{s}</div>)}</div> : null}
    </Animate>
  );
}
function IlluData(raw) {
  const props = raw || {};
  const px = (n) => Math.round(n * kitU());
  const title = kitFit(props.title || "关键数据对照", 900, 1, 54, 42);
  // 出处一行放下：先缩字号，仍放不下就在词边界截断加「…」（不切半个拉丁词）
  const note = kitFit(props.note || "本文为科技前沿资讯科普，不构成医疗建议", 880, 1, 40, 34);
  const lines = String(props.cards || "").split(/\n+/).map((s) => s.trim()).filter(Boolean).slice(0, 3);
  const cards = lines.length ? lines : ["对照组|—|请输入数据", "实验组|—|请输入数据"];
  return (
    <AbsoluteFill style={{ backgroundColor: C.paper, fontFamily: KIT_FACE, color: C.ink }}>
      <style>{KIT_CSS}</style>
      <KitDrift u={kitU()}>
        <Animate enter="rise" at={0} style={{ fontSize: px(title.size), fontWeight: 800, color: C.ink, textAlign: "center", marginBottom: px(24) }}>{title.lines[0]}</Animate>
        <div style={{ display: "flex", gap: px(20), flex: 1, minHeight: 0, alignItems: "stretch" }}>
          {cards.map((ln, i) => <DataCard key={i} line={ln} i={i} px={px} fitW={cardFitW(cards.length)} />)}
        </div>
        <div style={{ alignSelf: "center", background: C.ink, borderRadius: 999, padding: px(8) + "px " + px(28) + "px", marginTop: px(12) }}>
          <div style={{ fontSize: px(note.size), color: C.white, fontWeight: 700, whiteSpace: "nowrap" }}>{note.lines[0]}</div>
        </div>
      </KitDrift>
    </AbsoluteFill>
  );
}
registerRoot(() => (<Composition id="raibbit" component={IlluData} width={KIT_W} height={KIT_H} fps={KIT_FPS} durationInFrames={90}
  defaultProps={{ title: "关键数据对照", cards: "对照组|—|请输入数据\n实验组|—|请输入数据", note: "本文为科技前沿资讯科普，不构成医疗建议" }} calculateMetadata={kitMetadata} />));
