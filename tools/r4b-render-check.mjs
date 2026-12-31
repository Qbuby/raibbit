// 第 4 轮补丁 b 的本地渲染抽帧：用 raea 在本机渲染改过的对照页 / 数据卡（和服务端同一套 buildEdit + props.json），
// 取片尾前 0.4 秒的帧拼成一张图，确认左栏名称不被气泡挡、2/3 显示完整、3 张卡不出框。用法：node tools/r4b-render-check.mjs
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir, homedir } from "node:os";
import { spawnSync } from "node:child_process";
import { buildEdit } from "../server/anim/index.mjs";

const ROOT = process.cwd() + "/";
const RAEA = process.env.RAEA_BIN || join(homedir(), ".raea", "bin", process.platform === "win32" ? "raea.exe" : "raea");
const FF = process.env.FFMPEG || "ffmpeg";
const OUT = join(homedir(), ".zcode", "qa");
mkdirSync(OUT, { recursive: true });
const NOTE = "新英格兰医学杂志 2026";
const cases = [
  ["illu-experiment", { title: "司美格鲁肽 vs 安慰剂", leftTitle: "司美格鲁肽组", leftNote: "平均减重14.9%", rightTitle: "安慰剂组", rightNote: "平均减重2.4%", note: NOTE }],
  ["illu-experiment", { title: "研究阶段与代价", leftTitle: "已发表试验", leftNote: "68周 14.9%", rightTitle: "停药反弹", rightNote: "约回升2/3", note: NOTE }],
  ["illu-data", { title: "关键数据", cards: "平均减重|14.9%|司美格鲁肽组68周\n安慰剂组|2.4%|同期对照\n停药1年后|2/3|体重回升", note: NOTE }],
  ["illu-data", { title: "停药后体重变化", cards: "停药1年后|2/3|减重反弹", note: NOTE }]
];
const lines = [];
const frames = [];
cases.forEach(([id, props], i) => {
  const dir = join(tmpdir(), "r4b-" + i);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "edit.tsx"), buildEdit(readFileSync(ROOT + "server/anim/compositions/" + id + ".tsx", "utf8")), "utf8");
  writeFileSync(join(dir, "props.json"), JSON.stringify({ ...props, seconds: 3, width: 1080, height: 666 }), "utf8");
  const t0 = Date.now();
  const r = spawnSync(RAEA, ["render", "edit.tsx", "--props", "props.json", "-o", "out.mp4", "--manifest", "out.render.json"], { cwd: dir, encoding: "utf8", timeout: 180000, windowsHide: true });
  const mp4 = join(dir, "out.mp4");
  const ok = existsSync(mp4) && statSync(mp4).size > 1024;
  const why = ok ? "" : " " + (String(r.stdout || "") + " " + String(r.stderr || "") + " " + String(r.error || "")).replace(/\s+/g, " ").slice(-360);
  lines.push("P" + (i + 1) + " " + id + " render=" + (ok ? "ok" : "FAIL") + " " + (Date.now() - t0) + "ms" + why);
  if (!ok) return;
  const png = join(dir, "f.png");
  spawnSync(FF, ["-v", "error", "-y", "-sseof", "-0.4", "-i", mp4, "-frames:v", "1", "-vf", "scale=540:-1", png], { windowsHide: true });
  if (existsSync(png)) frames.push(png);
});
if (frames.length === 4) {
  const grid = join(tmpdir(), "r4b-grid.png");
  const args = ["-v", "error", "-y"];
  for (const f of frames) args.push("-i", f);
  args.push("-filter_complex", "xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0", grid);
  spawnSync(FF, args, { windowsHide: true });
  const jpg = join(OUT, "r4b-grid.jpg");
  let size = 0;
  let used = "";
  outer: for (const w of [800, 720, 640, 560]) for (const q of [5, 8, 12, 16, 22]) {
    spawnSync(FF, ["-v", "error", "-y", "-i", grid, "-vf", "scale=" + w + ":-1", "-q:v", String(q), jpg], { windowsHide: true });
    size = existsSync(jpg) ? statSync(jpg).size : 0;
    used = "w=" + w + " q=" + q;
    if (size && size <= 40000) break outer;
  }
  lines.push("grid -> " + jpg + " " + used + " bytes=" + size);
} else lines.push("frames=" + frames.length);
console.log(lines.join("\n"));
