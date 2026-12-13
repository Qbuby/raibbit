// 数一帧到底发了多少条 canvas 指令 —— 用来解释 raea 的每帧耗时。
// 用法：node tools/count-ops.mjs [props.json]
import { readFileSync } from "node:fs";
import { createTemplate } from "../dist/template.mjs";

const propsPath = process.argv[2] || "server/raea/props.json";
const payload = JSON.parse(readFileSync(propsPath, "utf8"));

const OBJ_METHODS = new Set([
  "measureText", "createLinearGradient", "createRadialGradient", "createConicGradient",
  "createPattern", "getImageData", "createImageData", "getTransform"
]);

const counts = Object.create(null);
let depth = 0;

function makeCtx(canvas) {
  const store = { canvas };
  return new Proxy(store, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k === "symbol") return undefined;
      if (OBJ_METHODS.has(k)) {
        return (...a) => {
          counts[k] = (counts[k] || 0) + 1;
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
      return (...a) => {
        counts[k] = (counts[k] || 0) + 1;
        if (k === "save") depth++;
        if (k === "restore") depth--;
        return undefined;
      };
    },
    set(t, k, v) { t[k] = v; return true; }
  });
}

function makeCanvas(w = 300, h = 150) {
  const c = { width: w, height: h };
  c.getContext = () => makeCtx(c);
  return c;
}

const state = JSON.parse(JSON.stringify(payload.project || {}));
state.slides = state.slides || [];
state.stickers = state.stickers || [];

const tpl = createTemplate({ state, makeCanvas });
const tm = tpl.getTimeline();
console.log(`时间线：总长 ${tm.total}s，封面 ${tm.covDur}s，分幕 ${tm.ranges.length} 个`);
console.log(`按 30fps 折算 ${Math.round(tm.total * 30)} 帧\n`);

// 采样几个时刻：每幕开头/中间，以及最后一帧
const samples = [];
for (const r of tm.ranges) {
  samples.push(Number((r.start + 0.4).toFixed(2)));
  samples.push(Number(((r.start + r.end) / 2).toFixed(2)));
}
samples.push(Number((tm.total - 0.1).toFixed(2)));

const perFrame = [];
for (const t of samples) {
  for (const k of Object.keys(counts)) delete counts[k];
  depth = 0;
  const ctx = makeCtx({ width: 1080, height: 1920 });
  tpl.renderSceneBase(ctx, t, tm, null);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  perFrame.push({ t, total, counts: { ...counts } });
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 8)
    .map(([k, v]) => `${k}=${v}`).join("  ");
  console.log(`t=${String(t).padStart(6)}s  指令总数 ${String(total).padStart(5)}  ${top}`);
}

const avg = (key) => perFrame.reduce((a, f) => a + (f.counts[key] || 0), 0) / perFrame.length;
const avgTotal = perFrame.reduce((a, f) => a + f.total, 0) / perFrame.length;

console.log("\n—— 每帧平均 ——");
for (const k of ["fillText", "strokeText", "measureText", "drawImage", "fillRect", "stroke", "fill", "save", "restore"]) {
  console.log(`  ${k.padEnd(12)} ${avg(k).toFixed(1)}`);
}
console.log(`  ${"合计".padEnd(12)} ${avgTotal.toFixed(1)}`);

// 用 cost-probe 实测的单指令开销外推
const COST = { fillText: 6.1, strokeText: 6.1, measureText: 1.1, drawImage: 15.5 };
let est = 0;
for (const [k, c] of Object.entries(COST)) est += avg(k) * c;
console.log(`\n按 cost-probe 实测单价外推：约 ${est.toFixed(0)} ms/帧（未含 fillRect/stroke 等）`);
console.log(`成片 ${Math.round(tm.total * 30)} 帧 ≈ ${(est * tm.total * 30 / 1000 / 60).toFixed(1)} 分钟`);
