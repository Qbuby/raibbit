// Raibbit 模板 → raea composition
// 渲染逻辑不在这里：这里只负责「把工程 payload + 素材变成 state，然后调模板模块画一帧」。
// 模板模块由 tools/extract-template.mjs 从工坊源码抽出，再由 tools/build-raea-comp.mjs 内联到本文件，
// 浏览器预览与 raea 成片共用同一份，所以两边画面一致。
//
// 用法（由 server/render.mjs 调起）：
//   raea render comp.tsx -o out.mp4 --props props.json --frames N
//
// props 形状：
//   { project: <工坊工程 payload>, assets: { master?, cover?, slides?: string[], stickers?: string[] } }
//   assets 里是素材的绝对路径（服务端从资产库解析出来的）。
import { AbsoluteFill, Composition, registerRoot, useCurrentFrame } from "raea";
import { continueRender, delayRender } from "raea/hold";
import { loadFont } from "raea/text";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

// @@TEMPLATE@@

const W = 1080;
const H = 1920;
const FPS = 30;

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => {
      console.error("[raibbit] 图片加载失败:", src);
      resolve(null);
    };
    im.src = src;
  });
}

function TemplateComp(props) {
  const { project, assets } = props;
  const frame = useCurrentFrame();
  const canvasRef = useRef(null);
  const [tpl, setTpl] = useState(null);
  // 首帧画完才放行：素材载入后 setTpl 触发重绘，如果此时就 continueRender，
  // raea 会在模板画第一帧之前把画面取走（实测得到全黑帧）。
  const holdRef = useRef(null);
  const releasedRef = useRef(false);
  if (holdRef.current === null) holdRef.current = delayRender("raibbit: 首帧");
  const release = () => {
    if (releasedRef.current) return;
    releasedRef.current = true;
    continueRender(holdRef.current);
  };

  // 素材只在首帧前载入一次；之后每帧只重画
  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        loadFont("Noto Serif SC");           // 与浏览器预览同一套字体，度量才对得上

        const state = JSON.parse(JSON.stringify(project || {}));
        state.slides = state.slides || [];
        state.stickers = state.stickers || [];

        if (assets?.master) {
          state.customMasterImg = await loadImage(assets.master);
          state.masterMode = "custom";
        }
        if (assets?.cover) {
          state.coverImg = await loadImage(assets.cover);
        }
        for (let i = 0; i < state.slides.length; i++) {
          const src = (assets?.slides || [])[i];
          if (!src) continue;
          const im = await loadImage(src);
          if (im) { state.slides[i].imgEl = im; state.slides[i].mediaType = "image"; }
        }
        for (let i = 0; i < state.stickers.length; i++) {
          const src = (assets?.stickers || [])[i];
          if (!src) continue;
          const im = await loadImage(src);
          if (im) { state.stickers[i].img = im; state.stickers[i].frames = []; state.stickers[i].durations = []; }
        }

        const t = createTemplate({
          state,
          makeCanvas: (w, h) => new OffscreenCanvas(w, h)
        });
        if (!dead) setTpl(t);
      } catch (e: any) {
        console.error("[raibbit] 初始化失败: " + (e && e.message));
        if (!dead) release();
      }
    })();
    return () => { dead = true; };
  }, []);

  // 每帧：t = frame / fps，画一帧
  useEffect(() => {
    if (!tpl || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext("2d");
    if (!ctx) return;
    const tm = tpl.getTimeline();
    try {
      tpl.renderSceneBase(ctx, frame / FPS, tm, null);
    } catch (e: any) {
      console.error("[raibbit] 渲染失败: " + (e && e.message) + " @ " + (e && e.stack));
      release();
      throw e;
    }
    release();   // 画完再放行
  }, [tpl, frame]);

  return (
    <AbsoluteFill>
      <canvas ref={canvasRef} width={W} height={H} style={{ width: "100%", height: "100%" }} />
    </AbsoluteFill>
  );
}

/**
 * 成片时长由工程决定（分幕数 × 每幕时长 + 封面）。
 * raea 的 --frames 只对「没有 <Composition>」的文件生效，所以时长必须在 calculateMetadata 里算出来。
 * calculateMetadata 跑在 OffscreenCanvas 还不存在的时机，所以这里给模板一套空画布：
 * getTimeline() 只读 dur / cover* 字段，构造期那段宣纸纹理画进空画布也不影响结果。
 */
function stubCanvas() {
  const OBJ = new Set(["measureText", "createLinearGradient", "createRadialGradient",
    "createConicGradient", "createPattern", "getImageData", "createImageData", "getTransform"]);
  const mkCtx = (canvas: any) => new Proxy({ canvas } as any, {
    get(t: any, k: any) {
      if (k in t) return t[k];
      if (typeof k === "symbol") return undefined;
      if (OBJ.has(k)) {
        return (...a: any[]) => {
          if (k === "measureText") return { width: String(a[0] || "").length * 30, actualBoundingBoxAscent: 20, actualBoundingBoxDescent: 5 };
          if (k === "getImageData") return { data: new Uint8ClampedArray(4), width: 1, height: 1 };
          if (k === "createImageData") {
            const w = Number(a[0]) || 1, h = Number(a[1]) || 1;
            return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
          }
          if (k === "getTransform") return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
          return { addColorStop() {} };
        };
      }
      return () => undefined;
    },
    set(t: any, k: any, v: any) { t[k] = v; return true; }
  });
  return (w: number, h: number) => {
    const c: any = { width: w, height: h };
    c.getContext = () => mkCtx(c);
    return c;
  };
}

function framesOf(project: any, assets: any) {
  try {
    const state = JSON.parse(JSON.stringify(project || {}));
    state.slides = Array.isArray(state.slides) ? state.slides : [];
    state.stickers = [];
    if (assets?.cover) state.coverImg = {};   // 占位：getActiveCoverDur 只判断真假
    const t = createTemplate({ state, makeCanvas: stubCanvas() });
    const tm = t.getTimeline();
    return Math.max(1, Math.round(tm.total * FPS));
  } catch (e: any) {
    console.error("[raibbit] 时长推算失败，按 6 秒兜底: " + (e && e.message));
    return 180;
  }
}

registerRoot(() => (
  <Composition
    id="raibbit"
    component={TemplateComp}
    width={W}
    height={H}
    fps={FPS}
    durationInFrames={180}
    defaultProps={{ project: {}, assets: {} }}
    calculateMetadata={({ props }: any) => ({
      durationInFrames: framesOf(props?.project, props?.assets)
    })}
  />
));
