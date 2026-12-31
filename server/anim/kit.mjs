// 代码动画套件：所有动画共用的配色、字体、版式工具。
// raea 会把入口文件暂存到临时目录再打包，相对导入解析不到，
// 所以套件不能 import，只能在渲染前内联到每个 edit.tsx 的顶部（见 index.mjs 的 buildEdit）。
import { pathToFileURL } from "node:url";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/** 与视频工坊同一套纸墨配色（工坊 PAL）。金色只做色块不做字：在纸色底上只有 2.8:1，raea check 会判不合格。 */
export const KIT = {
  paper: "#F5F2EB",
  paperHi: "#FAF8F3",
  paperEdge: "#ECE6D8",
  pine: "#183B37",
  pineMid: "#2B5B54",
  gold: "#B68938",
  goldLight: "#DEC07B",
  crimson: "#A63429",
  metaText: "#5F6663",
  hairline: "#D2CAB8"
};

/** 默认出片尺寸：中间轮播视窗默认 932×574（约 16:10），按 1080 宽出片留余量 */
export const DEFAULT_SIZE = { width: 1080, height: 666 };
export const FPS = 30;
const FONT_FILE = join(HERE, "kit", "fonts", "NotoSansSC-VF.ttf"); // Noto Sans SC，SIL OFL 1.1（许可见同目录 OFL.txt）

/**
 * 内联进 edit.tsx 顶部的代码：KIT 配色、KIT_CSS 字体声明、KitDrift 持续微动、kitMetadata（时长/尺寸）、kit* 排版工具。
 * 模板只管 `import ... from "raea"`，其余全从这里拿。
 * 套件自己的引入全部带 __kit 前缀，避免和模板的引入重名。
 */
export function buildPrelude() {
  const fontUrl = pathToFileURL(FONT_FILE).href;
  const css = `@font-face { font-family: "Raibbit Sans"; src: url("${fontUrl}"); font-weight: 100 900; font-style: normal; }`;
  return `// ---- 由服务端自动生成：套件（配色 / 字体 / 持续微动 / 排版工具），手写模板时不要重复定义 ----
import { Animate as __kitAnimate, track as __kitTrack, useVideoConfig as __kitUseVideoConfig } from "raea";
import { useMemo as __kitUseMemo } from "react";

const KIT = ${JSON.stringify(KIT)};
const KIT_CSS = ${JSON.stringify(css)};
const KIT_FPS = ${FPS};
const KIT_W = ${DEFAULT_SIZE.width};
const KIT_H = ${DEFAULT_SIZE.height};
const KIT_FACE = "'Raibbit Sans'";
const KIT_PAD_X = 64; // 质检要求左右 34px、上下 74px 内不放字；上下多留一截，留给持续微动的推近
const KIT_PAD_Y = 88;
const KIT_INNER = KIT_W - KIT_PAD_X * 2;

/** 时长与尺寸由 props 决定：接口按「本幕时长 × 轮播视窗比例」出片 */
function kitMetadata({ props }) {
  const p = props || {};
  const seconds = Math.min(30, Math.max(0.5, Number(p.seconds) || 5));
  return {
    durationInFrames: Math.max(1, Math.round(seconds * KIT_FPS)),
    width: Math.max(16, Math.round(Number(p.width) || KIT_W)),
    height: Math.max(16, Math.round(Number(p.height) || KIT_H)),
  };
}

/** 设计稿按 KIT_W×KIT_H 排版，实际尺寸不同时整体等比缩放；返回缩放系数 */
function kitU() {
  const c = __kitUseVideoConfig();
  return Math.min(c.width / KIT_W, c.height / KIT_H);
}

/** 内容的包装：带标准留白、纵向 flex；并在整段片子里极缓慢推近（1 → 1.03），旁白期间画面不会完全静止 */
function KitDrift({ u = 1, children }) {
  const { durationInFrames } = __kitUseVideoConfig();
  const last = Math.max(2, durationInFrames - 1);
  const anim = __kitUseMemo(() => ({ scale: __kitTrack({ 0: 1, [last]: 1.03 }, "linear") }), [last]);
  return (
    <__kitAnimate animate={anim} style={{
      position: "absolute", left: 0, top: 0, right: 0, bottom: 0, boxSizing: "border-box",
      padding: Math.round(KIT_PAD_Y * u) + "px " + Math.round(KIT_PAD_X * u) + "px",
      display: "flex", flexDirection: "column", transformOrigin: "50% 50%",
    }}>
      {children}
    </__kitAnimate>
  );
}

/** 字符串清洗：去控制字符、压空白、限长 */
function kitStr(v, max = 40) {
  return String(v == null ? "" : v).replace(/[\\u0000-\\u001f\\u007f]+/g, " ").replace(/\\s+/g, " ").trim().slice(0, max);
}
/** 列表：接受数组，或按换行/分号拆的字符串 */
function kitList(v, max = 4, maxLen = 24) {
  const arr = Array.isArray(v) ? v : String(v == null ? "" : v).split(/\\n|[；;]/);
  return arr.map((x) => kitStr(x, maxLen)).filter(Boolean).slice(0, max);
}
/** 数字参数：留空（"" 或 null）取兜底值 fb——Number("") 是 0，不能直接转 */
function kitNum(v, fb = 0) {
  if (v == null || (typeof v === "string" && v.trim() === "")) return fb;
  const n = Number(v);
  return Number.isFinite(n) ? n : fb;
}
/** 一个字符的宽度（em）：CJK 按 1，其余按 0.6（取偏宽，宁可早换行） */
function kitEmChar(ch) { return ch.codePointAt(0) > 0x2E7F ? 1 : 0.6; }
function kitWidth(text, size) {
  let w = 0;
  for (const ch of String(text || "")) w += kitEmChar(ch) * size;
  return w;
}
/** 不能出现在行首的标点 */
const KIT_NO_START = /^[，。、；：？！）〕〉》」』】〗〙〛…％%‰℃·,.!?:;)”’]+$/;
/** 折行的最小单位：一个 CJK 字符；拉丁字母/数字连成的串（含内部标点）不在中间断开；空白 */
function kitAtoms(text) {
  const toks = String(text || "").match(/[\\u2E80-\\u9FFF\\uF900-\\uFAFF\\uFF00-\\uFFEF\\u3000-\\u303F]|[^\\s\\u2E80-\\u9FFF\\uF900-\\uFAFF\\uFF00-\\uFFEF\\u3000-\\u303F]+|\\s+/g) || [];
  const atoms = [];
  for (const t of toks) {
    if (atoms.length && KIT_NO_START.test(t)) atoms[atoms.length - 1] += t;
    else atoms.push(t);
  }
  return atoms;
}
/** 显式折行：不依赖引擎的断行规则，CJK/英文/混排结果一致 */
function kitWrap(text, width, size) {
  const out = [];
  let line = "";
  let w = 0;
  for (const a of kitAtoms(text)) {
    const isSpace = /^\\s+$/.test(a);
    if (line && w + kitWidth(a, size) > width && !isSpace) {
      out.push(line);
      line = "";
      w = 0;
    }
    if (!line && isSpace) continue;
    line += a;
    w += kitWidth(a, size);
  }
  if (line) out.push(line);
  return out.map((l) => l.trim());
}
/** 末行孤字：末行只剩 1 个字（标点不算），如「正常进食速 / 度」；两字及以上（「AUC 0.70 / 辅助」）不动 */
function kitIsOrphan(lines) {
  if (lines.length < 2) return false;
  return [...lines[lines.length - 1]].filter((c) => /[A-Za-z0-9一-龥]/.test(c)).length === 1;
}
/** 末两行重新对半分：不切开拉丁串、不让标点开头（kitAtoms 已保证），找两行宽度最接近的切点 */
function kitBalance(lines, width, size) {
  if (lines.length < 2) return lines;
  const prev = lines[lines.length - 2];
  const last = lines[lines.length - 1];
  const glue = /[A-Za-z0-9]$/.test(prev) && /^[A-Za-z0-9]/.test(last) ? " " : "";
  const atoms = kitAtoms(prev + glue + last);
  let best = null;
  for (let i = 1; i < atoms.length; i++) {
    const a = atoms.slice(0, i).join("").trim();
    const b = atoms.slice(i).join("").trim();
    if (!a || !b) continue;
    const wa = kitWidth(a, size);
    const wb = kitWidth(b, size);
    if (wa > width || wb > width) continue;
    const d = Math.abs(wa - wb);
    if (!best || d < best.d) best = { a, b, d };
  }
  return best ? lines.slice(0, -2).concat([best.a, best.b]) : lines;
}
/** 在 width 宽、最多 maxLines 行内放下一段字：字号从 max 往 min 退，仍放不下就截短加省略号；
 *  放得下但末行是孤字时，先试缩字号少一行，不行就把末两行对半分（避免「正常进食速 / 度」） */
function kitFit(text, width, maxLines, max, min) {
  const t = kitStr(text, 300);
  let size = max;
  let lines = kitWrap(t, width, size);
  while (lines.length > maxLines && size > min) {
    size -= 2;
    lines = kitWrap(t, width, size);
  }
  if (lines.length > maxLines) {
    let cut = t;
    while (cut && kitWrap(cut + "…", width, size).length > maxLines) cut = cut.slice(0, -1);
    // 切点落在拉丁词 / 数字中间（两侧都是非空白、非 CJK 字符，或数字后紧跟「万/亿/％」）就退到词首；整段只有一个超长词时只能硬切
    const tok = /[^\\s\\u2E80-\\u9FFF\\uF900-\\uFAFF\\uFF00-\\uFFEF\\u3000-\\u303F]/;
    const rest = t.slice(cut.length);
    if (cut && rest && ((tok.test(cut.slice(-1)) && tok.test(rest.charAt(0))) || (/[0-9]$/.test(cut) && /^[万亿千百％‰倍]/.test(rest)))) {
      const back = cut.replace(/[^\\s\\u2E80-\\u9FFF\\uF900-\\uFAFF\\uFF00-\\uFFEF\\u3000-\\u303F]+$/, "");
      if (back.trim()) cut = back;
    }
    lines = cut ? kitWrap(cut.replace(/[\\s,，;；:：]+$/, "") + "…", width, size) : [];
  } else if (kitIsOrphan(lines, size)) {
    let s2 = size;
    let l2 = lines;
    while (s2 > min && l2.length >= lines.length) {
      s2 -= 2;
      l2 = kitWrap(t, width, s2);
    }
    if (l2.length < lines.length) { size = s2; lines = l2; }
    if (kitIsOrphan(lines, size)) lines = kitBalance(lines, width, size);
  }
  return { lines, size };
}
/** 标题和出处同占一行：出处最多占四成宽，剩下的给标题 */
function kitHeadFit(titleText, noteText, width, titleMax, titleMin) {
  const note = kitFit(noteText, Math.round(width * 0.4), 1, 40, 32);
  const room = width - (note.lines[0] ? kitWidth(note.lines[0], note.size) + 48 : 0);
  return { title: kitFit(titleText, room, 1, titleMax, titleMin), note };
}
/** 顶部一行：标题（rise 入场）在左，出处小字（fade 入场，可不给）靠右。title / note 是 kitFit 的结果 */
function KitHead({ title, note, px, at = 0, noteAt = 26, color }) {
  const noteLine = note ? note.lines[0] : "";
  const noteSize = note ? note.size : 0;
  return (
    <div style={{ display: "flex", alignItems: "baseline", flexShrink: 0 }}>
      {title.lines[0] ? (
        <__kitAnimate enter="rise" at={at} style={{ fontSize: px(title.size), fontWeight: 900, lineHeight: 1.1, color: color || KIT.pine, whiteSpace: "nowrap" }}>
          {title.lines[0]}
        </__kitAnimate>
      ) : null}
      {noteLine ? (
        <__kitAnimate enter="fade" at={noteAt} style={{ marginLeft: "auto", paddingLeft: px(24), fontSize: px(noteSize), fontWeight: 500, lineHeight: 1.1, color: KIT.metaText, whiteSpace: "nowrap" }}>
          {noteLine}
        </__kitAnimate>
      ) : null}
    </div>
  );
}

/** 把 kitFit 的结果逐行渲染出来（每行不折行） */
function KitLines({ fit, style }) {
  return fit.lines.map((line, i) => <div key={i} style={{ whiteSpace: "nowrap", ...style }}>{line}</div>);
}

/* ---------- 深色科研面板的图形件（SVG）：DNA 双螺旋 / 环形仪表 / 印章标签 / 标签页头 / 声明条 ---------- */
const KIT_DARK = {
  bg: "#0C1E1B", panel: "#122C27", panelHi: "#173A34", line: "#2C5C53",
  ink: "#EAF2EE", sub: "#A6C6BE", gold: "#E3C887", red: "#F08A7C", teal: "#6FCFB8"
};

/** DNA 双螺旋：两条相位相反的正弦 + 横档连接线；phase 0→1 让它缓慢转动 */
function KitHelix({ w = 300, h = 220, phase = 0, color = KIT_DARK.teal, bar = KIT_DARK.gold, px = (n) => n }) {
  const W = px(w), H = px(h), n = 18;
  const pts = (sgn) => {
    let d = "";
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = t * W;
      const y = H / 2 + sgn * Math.sin(t * Math.PI * 2.5 + phase * Math.PI * 2) * (H * 0.36);
      d += (i ? "L" : "M") + Math.round(x) + " " + Math.round(y);
    }
    return d;
  };
  const rungs = [];
  for (let i = 1; i < n; i += 2) {
    const t = i / n;
    const x = Math.round(t * W);
    const y = Math.round(Math.sin(t * Math.PI * 2.5 + phase * Math.PI * 2) * (H * 0.36));
    rungs.push(<line key={i} x1={x} y1={Math.round(H / 2 - y)} x2={x} y2={Math.round(H / 2 + y)} stroke={bar} strokeWidth={Math.max(2, Math.round(px(3)))} strokeLinecap="round" opacity={0.85} />);
  }
  return (
    <svg viewBox={"0 0 " + W + " " + H} width={W} height={H} style={{ display: "block" }}>
      {rungs}
      <path d={pts(1)} fill="none" stroke={color} strokeWidth={Math.max(3, Math.round(px(7)))} strokeLinecap="round" />
      <path d={pts(-1)} fill="none" stroke={color} strokeWidth={Math.max(3, Math.round(px(7)))} strokeLinecap="round" opacity={0.75} />
    </svg>
  );
}

/** 环形仪表：pct 0–100 的弧 + 中间百分比数字 */
function KitRing({ size = 180, pct = 0, color = KIT_DARK.gold, track = KIT_DARK.panelHi, px = (n) => n, label = "" }) {
  const S = px(size), sw = Math.max(6, Math.round(px(16)));
  const r = (S - sw) / 2, c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, pct));
  const fs = Math.max(40, Math.round(px(size * 0.26)));
  return (
    <div style={{ position: "relative", width: S, height: S, flexShrink: 0 }}>
      <svg viewBox={"0 0 " + S + " " + S} width={S} height={S} style={{ display: "block", transform: "rotate(-90deg)" }}>
        <circle cx={S / 2} cy={S / 2} r={r} fill="none" stroke={track} strokeWidth={sw} />
        <circle cx={S / 2} cy={S / 2} r={r} fill="none" stroke={color} strokeWidth={sw} strokeLinecap="round"
          strokeDasharray={Math.round(c) + " " + Math.round(c)} strokeDashoffset={Math.round(c * (1 - p / 100))} />
      </svg>
      <div style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        <div style={{ fontSize: fs, fontWeight: 900, color: KIT_DARK.ink, lineHeight: 1 }}>{Math.round(p) + "%"}</div>
        {label ? <div style={{ fontSize: 40, color: KIT_DARK.sub, marginTop: Math.round(px(6)) }}>{label}</div> : null}
      </div>
    </div>
  );
}

/** 印章式斜贴标签（如「未获批」「概念验证」），红框 + 斜体 */
function KitStamp({ text, px = (n) => n, color = KIT_DARK.red, rotate = -8 }) {
  const fit = kitFit(text, 300, 1, 44, 40);
  if (!fit.lines[0]) return null;
  return (
    <div style={{ display: "inline-flex", padding: Math.round(px(8)) + "px " + Math.round(px(20)) + "px", border: Math.max(2, Math.round(px(5))) + "px solid " + color, borderRadius: Math.round(px(10)), transform: "rotate(" + rotate + "deg)", backgroundColor: "rgba(12,30,27,0.86)" }}>
      <div style={{ fontSize: px(fit.size), fontWeight: 900, color: color, whiteSpace: "nowrap", letterSpacing: Math.round(px(2)) + "px" }}>{fit.lines[0]}</div>
    </div>
  );
}

/** 标签页头：左侧页码胶囊 + 标题 + 右侧来源胶囊 */
function KitTabHead({ idx = 1, total = 4, title = "", source = "", px = (n) => n }) {
  const t = kitFit(title, 560, 1, 40, 40);
  const s = kitFit(source, 300, 1, 26, 22);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: px(16), flexShrink: 0, paddingBottom: px(14), borderBottom: "1px solid " + KIT_DARK.line }}>
      {idx ? (
        <div style={{ flexShrink: 0, padding: px(6) + "px " + px(18) + "px", borderRadius: px(8), border: "1px solid " + KIT_DARK.gold, color: KIT_DARK.gold, fontSize: px(24), fontWeight: 800, whiteSpace: "nowrap" }}>
          {"P" + idx + (total ? " · " + total + "P" : "")}
        </div>
      ) : null}
      {t.lines[0] ? <div style={{ fontSize: px(t.size), fontWeight: 800, color: KIT_DARK.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{t.lines[0]}</div> : null}
      {s.lines[0] ? <div style={{ marginLeft: "auto", paddingLeft: px(16), fontSize: px(s.size), color: KIT_DARK.sub, whiteSpace: "nowrap", flexShrink: 0 }}>{s.lines[0]}</div> : null}
    </div>
  );
}

/** 面板底部的声明条 */
function KitDisclaimer({ text, px = (n) => n }) {
  const f = kitFit(text, KIT_INNER, 1, 40, 40);
  if (!f.lines[0]) return null;
  return (
    <div style={{ flexShrink: 0, textAlign: "center", fontSize: px(f.size), color: KIT_DARK.sub, paddingTop: px(12), borderTop: "1px solid " + KIT_DARK.line, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
      {f.lines[0]}
    </div>
  );
}
// ---- 套件结束 ----
`;
}
