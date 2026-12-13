// 用假 canvas 在 Node 里跑抽出来的模板模块：
// 不验证画面，只验证「引用完整、不抛异常」——缺一个依赖这里就 ReferenceError。
import { createTemplate } from "../dist/template.mjs";

/* ---------------- 假 canvas ---------------- */
const OBJ_METHODS = new Set([
  "measureText", "createLinearGradient", "createRadialGradient", "createConicGradient",
  "createPattern", "getImageData", "createImageData", "getTransform"
]);

function makeCtx(canvas) {
  const store = { canvas };
  return new Proxy(store, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k === "symbol") return undefined;
      if (OBJ_METHODS.has(k)) {
        return (...a) => {
          if (k === "measureText") {
            const s = String(a[0] || "");
            return { width: s.length * 30, actualBoundingBoxAscent: 20, actualBoundingBoxDescent: 5 };
          }
          if (k === "getImageData") return { data: new Uint8ClampedArray(4), width: 1, height: 1 };
          if (k === "createImageData") {
            const w = Number(a[0]) || 1, h = Number(a[1]) || 1;
            return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
          }
          if (k === "getTransform") return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
          return { addColorStop() {} };
        };
      }
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; }
  });
}

function makeCanvas(w = 300, h = 150) {
  const c = { width: w, height: h };
  c.getContext = () => makeCtx(c);
  return c;
}

/* ---------------- 一份真实形态的工程 state ---------------- */
const slide = (i, key, copy, caption) => ({
  id: i, name: `P${i}`, mediaType: "builtin", presetKey: key,
  imgEl: null, videoEl: null, remoteVideoEl: null, clipStart: 0, srcName: "",
  dur: 6.5, fit: "cover", mediaZoom: 1.0, mediaPosX: 50, mediaPosY: 50,
  kenBurns: true, unmuted: false, caption, copy,
  videoGainNode: null, videoConnected: false
});

const state = {
  masterMode: "builtin", customMasterImg: null, customMasterDataUrl: "", customMasterName: "",
  win: { x: 66, y: 520, w: 948, h: 590 },
  headline1: "寿命理论上能改写至[圈]几千上万岁[/圈]",
  headline2: "可刻在DNA里的剧本却[红线]命中注定无法改变[/红线]",
  headline3: "",
  meta: "生命科学深度思辨 · 延寿工程 vs. 行为遗传学 | 2026 前沿观察",
  coverEnabled: false, coverImg: null, coverDataUrl: "", coverName: "", coverDur: 1.5,
  coverFit: "cover", coverMotion: "zoom-in", coverTrans: "fade", coverSync: "extend",
  autoDualOnCover: true, layoutStyle: "classic-title", showMetaInDual: false,
  dualMeta: "生命科学深度思辨", topFixedCopy: "上正文测试 [圈]重点[/圈]",
  titleSize: 54, topBodySize: 40, bodySize: 42,
  titleOffX: 0, titleOffY: 0, topBodyOffX: 0, topBodyOffY: 0, bodyOffX: 0, bodyOffY: 0,
  titleAlign: "left", topBodyAlign: "left", bodyAlign: "left",
  lineSizes: [0, 0, 0], lineOffX: [0, 0, 0], lineOffY: [0, 0, 0],
  titleFont: "serif", topBodyFont: "serif", bodyFont: "serif", copyFont: "serif",
  circleStyle: "single", circleColor: "#A63429", underlineStyle: "brush", strokeWidth: 4.5, animatePen: true,
  slides: [
    slide(1, "longevity-10k", "前沿生命科学正打破寿命天花板：[圈]几千上万岁[/圈]，衰老变成[红线]可改写的程序[/红线]。", "图 1. 表观遗传重编程"),
    slide(2, "dna-script-card", "人从降生那一刻，[圈]命运早已写好剧本[/圈]——[红线]DNA悄悄埋下伏笔[/红线]。", "图 2. 双生子追踪"),
    slide(3, "hardware-vs-code", "延长了[圈]运行时间[/圈]，改不了[红线]出厂的剧本[/红线]。", "图 3. 硬件 vs 代码")
  ],
  activeSlideIdx: 0,
  copyMode: "fixed", outerStatic: false, captionMode: "fixed",
  fixedCaption: "图 1. 前沿观察", showWinHud: true, copyTrackTiming: "auto",
  copyTracks: [{ id: 101, name: "文1", dur: 6.5, caption: "图 1.", copy: "独立文案 [圈]重点[/圈]" }],
  activeCopyTrackIdx: 0, customClips: [],
  fixedCopy: "随着表观遗传重编程突破，人类寿命理论上已能改写至[圈]几千上万岁[/圈]；\n但遗传学研究却揭示：财富、性格、样貌，早在出生前就被[红线]DNA悄悄埋下伏笔[/红线]。",
  exportFormat: "mp4", exportFps: 30, exportBitrate: 12000000,
  bgmStyle: "piano", bgmVol: 0.4, hasVoice: false, voiceDur: 0, autoDuck: true,
  stickers: [], selectedStickerId: null,
  currentTime: 0, isPlaying: false, isRecording: false, lastTs: 0, rafId: null
};

/* ---------------- 跑 ---------------- */
let ok = 0;
function check(label, fn) {
  try {
    const r = fn();
    console.log(`✅ ${label}${r !== undefined ? ` → ${r}` : ""}`);
    ok++;
  } catch (e) {
    console.log(`❌ ${label}\n   ${e.constructor.name}: ${e.message}`);
    const m = /(\w+) is not defined/.exec(e.message);
    if (m) console.log(`   ↑ 抽漏了依赖：${m[1]}`);
    process.exitCode = 1;
  }
}

const tpl = createTemplate({ state, makeCanvas });
const mainCtx = makeCanvas(1080, 1920).getContext("2d");
const coverCtx = makeCanvas(1080, 1920).getContext("2d");

check("getTimeline", () => {
  const tm = tpl.getTimeline();
  if (!tm.ranges.length) throw new Error("时间轴为空");
  return `${tm.ranges.length} 幕 / 总长 ${tm.total}s`;
});

check("getCopyTimeline", () => {
  const ct = tpl.getCopyTimeline(19.5);
  return `${ct.ranges.length} 段`;
});

check("renderToContext（经典标题版 · t=1.0）", () => tpl.renderToContext(mainCtx, 1.0, tpl.getTimeline()));
check("renderToContext（t=10 跨幕）", () => tpl.renderToContext(mainCtx, 10, tpl.getTimeline()));
check("renderSceneBase（封面关闭）", () => tpl.renderSceneBase(mainCtx, 2, tpl.getTimeline(), coverCtx));

check("renderSceneBase（封面开启）", () => {
  state.coverEnabled = true;
  state.coverImg = { width: 1080, height: 1920, naturalWidth: 1080, naturalHeight: 1920 };
  state.coverDur = 1.5;
  const r = tpl.renderSceneBase(mainCtx, 0.5, tpl.getTimeline(), coverCtx);
  state.coverEnabled = false;
  state.coverImg = null;
  return `返回值 ${r}`;
});

check("无标题·上下双正文版式", () => {
  state.layoutStyle = "cover-dual-body";
  state.topFixedCopy = "上正文一段 [圈]重点[/圈]\n第二段";
  state.showMetaInDual = true;
  tpl.renderToContext(mainCtx, 3, tpl.getTimeline());
  state.layoutStyle = "classic-title";
  state.showMetaInDual = false;
});

check("per-slide 文案模式", () => {
  state.copyMode = "per-slide";
  state.captionMode = "follow";
  tpl.renderToContext(mainCtx, 8, tpl.getTimeline());
  state.copyMode = "fixed";
  state.captionMode = "fixed";
});

check("independent 文案模式", () => {
  state.copyMode = "independent";
  tpl.renderToContext(mainCtx, 5, tpl.getTimeline());
  state.copyMode = "fixed";
});

check("四个内置科研图", () => {
  for (const k of ["longevity-10k", "dna-script-card", "hardware-vs-code", "eternal-paradox"]) {
    state.slides[0].presetKey = k;
    tpl.renderToContext(mainCtx, 1, tpl.getTimeline());
  }
  state.slides[0].presetKey = "longevity-10k";
});

check("贴纸渲染", () => {
  state.stickers = [{
    id: 1, name: "s", dataUrl: "", img: { width: 100, height: 100, naturalWidth: 100, naturalHeight: 100 },
    isGif: false, frames: [], durations: [],
    x: 540, y: 960, w: 100, h: 100, opacity: 100, rot: 0, start: 0, dur: 0, smotion: "none", sdist: 900
  }];
  tpl.renderStickers(mainCtx, 1.0, false);
  state.stickers = [];
});

check("tokenizeMarkup / stripAllMarkup", () => {
  const toks = tpl.tokenizeMarkup("测试[圈]重点[/圈]", { id: 0, order: 0 });
  const plain = tpl.stripAllMarkup("测试[圈]重点[/圈]");
  if (!toks.length || plain !== "测试重点") throw new Error(`结果不对：${plain}`);
  return `${toks.length} token / "${plain}"`;
});

console.log(`\n${ok} 项通过${process.exitCode ? "，有失败" : ""}`);
