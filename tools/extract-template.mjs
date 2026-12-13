// 从工坊源码按行段抽出「渲染子集」，包成 createTemplate 工厂，产出 dist/template.mjs
// —— 工坊源码一行不改，raea 侧拿到可移植模块；行段靠 mustRange 断言，行号漂移就构建失败。
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const STUDIO = join(HERE, "..", "vendor", "studio-prototype.html");
const OUT = join(HERE, "..", "dist", "template.mjs");

const lines = readFileSync(STUDIO, "utf8").split("\n");

/** [起, 止, 说明] —— 1-based 闭区间；止行取「下一个声明的前一行」 */
const RANGES = [
  [2395, 2398, "W / H / DEFAULT_WIN / MAT_INSET"],
  [2400, 2418, "FONT_* / FONT_CHOICES / fontOf / 标点禁则"],
  [2420, 2432, "PAL 配色"],
  [2914, 2928, "safeNum / clamp / lerp / 缓动"],
  [2951, 3060, "roundRect / 路径 / drawMedia* / computeMediaRect / fitSingleLine"],
  [3062, 3198, "月亮兔徽标 / rebuildMasterCache"],
  [3202, 3408, "富文本标记：strip / tokenize / wrap / 缓存"],
  [3410, 3645, "手绘圈注 / 红下划线 / renderAnnotatedLine"],
  [3647, 3662, "isMediaCorsClean"],
  [3719, 3771, "视频未就绪占位"],
  [4040, 4387, "四个内置科研图 drawVisual*"],
  [4388, 4406, "getActiveVideoEl / getSlideFrameableSource"],
  [4498, 4535, "renderSlideMedia"],
  [4539, 4586, "封面时长 / getTimeline / getCopyTimeline"],
  [4588, 4877, "renderToContext / drawCoverTo"],
  [4923, 4952, "renderSceneBase（封面转场）"],
  [4957, 5023, "贴纸：帧选择 / 可见性 / 位置 / renderStickers"]
];

/** 行段首行必须以这些开头，否则说明工坊源码变了 */
const HEAD_GUARD = {
  2395: "const W = 1080",
  2420: "const PAL = {",
  2914: "const safeNum",
  3062: "function drawMoonRabbitEmblem",
  3202: "function stripAllMarkup",
  3410: "function drawCircleAnnotation",
  4040: "function drawVisualLongevity10k",
  4498: "function renderSlideMedia",
  4588: "function renderToContext",
  4923: "function renderSceneBase",
  4957: "function getStickerFrameIndex"
};

function mustRange(start, end, label) {
  for (const [ln, head] of Object.entries(HEAD_GUARD)) {
    if (Number(ln) === start) {
      const got = (lines[start - 1] || "").trim();
      if (!got.startsWith(head)) {
        throw new Error(`[${label}] 第 ${start} 行应为「${head}」，实际「${got.slice(0, 60)}」——工坊源码变了，行段要重算`);
      }
    }
  }
  const body = lines.slice(start - 1, end);
  if (!body.length) throw new Error(`[${label}] 行段 ${start}-${end} 为空`);
  return body.map((l) => l.replace(/^  /, "")).join("\n");   // 去掉 IIFE 的一层缩进
}

const body = RANGES.map(([s, e, label]) => {
  const code = mustRange(s, e, label);
  return `  /* ---- ${label}（工坊 ${s}-${e} 行）---- */\n${code}`;
}).join("\n\n");

/**
 * raea 的 CanvasRenderingContext2D 没有 createPattern（实测 0.1.17）。
 * 母版用它平铺宣纸纹理，这里换成兼容封装：浏览器走原生 pattern，raea 手工平铺。
 */
const PATTERN_RE = /[ \t]*const pat = g\.createPattern\(grainTile, "repeat"\);\s*\r?\n\s*if \(pat\) \{\s*\r?\n\s*g\.save\(\);\s*\r?\n\s*g\.globalAlpha = 0\.52;\s*\r?\n\s*g\.fillStyle = pat;\s*\r?\n\s*g\.fillRect\(0, 0, W, H\);\s*\r?\n\s*g\.restore\(\);\s*\r?\n\s*\}/;
const patternHits = body.match(new RegExp(PATTERN_RE.source, "g")) || [];
if (patternHits.length !== 1) {
  throw new Error(`createPattern 纹理块应命中 1 次，实际 ${patternHits.length} 次——工坊源码变了`);
}
const bodyPatched = body.replace(PATTERN_RE, `      g.save();
      g.globalAlpha = 0.52;
      fillPattern(g, grainTile, 0, 0, W, H);
      g.restore();`);

const FILL_PATTERN = `  /** 纹理平铺：原生 createPattern 优先，否则手工平铺（raea 走这条） */
  function fillPattern(g, tile, x, y, w, h) {
    if (typeof g.createPattern === "function") {
      const pat = g.createPattern(tile, "repeat");
      if (!pat) return;
      g.fillStyle = pat;
      g.fillRect(x, y, w, h);
      return;
    }
    const tw = tile && tile.width, th = tile && tile.height;
    if (!tw || !th) return;
    for (let ty = y; ty < y + h; ty += th) {
      for (let tx = x; tx < x + w; tx += tw) g.drawImage(tile, tx, ty);
    }
  }
`;

const out = `// 自动生成：node tools/extract-template.mjs
// 源文件：C:/Users/14798/Downloads/ai_studio_full.html（未改动）
// 渲染子集：给定 state（工程 payload）与 makeCanvas，画出任意时刻 t 的一帧。
// 浏览器与 raea 共用这一份，保证预览与成片一致。
//
// 用法：
//   const tpl = createTemplate({ state, makeCanvas: (w, h) => { const c = new OffscreenCanvas(w, h); return c; } });
//   const tm = tpl.getTimeline();
//   tpl.renderSceneBase(ctx, t, tm, coverCtx);

export const W = 1080;
export const H = 1920;

export function createTemplate({ state, makeCanvas }) {
  // 模块级缓存（工坊里是 document.createElement，这里换成注入的工厂）。
  // 必须在抽出的代码之前声明：宣纸纹理那段是立即执行函数，构造时就用 grainTile。
  // 尺寸用字面量，因为 W/H 在下面的代码段里才声明（TDZ）。
  const grainTile = makeCanvas(300, 300);
  const masterCache = makeCanvas(1080, 1920);
  let masterDirty = true;
  const mediaBufA = makeCanvas(1, 1);
  const mediaBufB = makeCanvas(1, 1);
  const mCtxA = mediaBufA.getContext("2d", { alpha: false });
  const mCtxB = mediaBufB.getContext("2d", { alpha: false });

${FILL_PATTERN}
${bodyPatched}

  return {
    W, H,
    getTimeline, getCopyTimeline, getActiveCoverDur,
    renderToContext, renderSceneBase, drawCoverTo,
    renderStickers, renderSlideMedia,
    tokenizeMarkup, stripAllMarkup, wrapMarkupCached,
    invalidateMaster() { masterDirty = true; },
    setMasterDirty(v) { masterDirty = v; }
  };
}
`;

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, out, "utf8");
// raea 只允许加载「它的 home 和项目目录」里的文件，所以给 raea 项目再放一份
const RAEA_COPY = join(HERE, "..", "server", "raea", "template.mjs");
mkdirSync(dirname(RAEA_COPY), { recursive: true });
writeFileSync(RAEA_COPY, out, "utf8");
console.log(`✅ ${OUT}`);
console.log(`✅ ${RAEA_COPY}`);
console.log(`   ${RANGES.length} 个行段，${(out.length / 1024).toFixed(1)} KB`);
