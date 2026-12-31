// 用用户上传的参考爆款生成 RSI 基准库种子（一次性脚本）。
// 客观指标由 ffprobe 实测；结构画像来自逐帧人工/AI 拆解的成熟模板参数。
// 用法：node server/seed-references.mjs [dataDir]
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const exec = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = process.argv[2] || join(HERE, "data");
const REFS = join(DATA, "references");
const REFVIDEOS = join(HERE, "..", "ref-videos");
const INDEX = join(REFS, "index.json");

// 参考片 → 拆解出的结构画像（来自逐帧拆解，参数见 RSI 视觉报告）
const SEEDS = [
  { file: "ref_46.mp4", title: "脑机接口轻松减重？康奈尔大学的实验是AI新突破还是另类减肥营销", platform: "抖音",
    metrics: { note: "用户上传的高质量参考片（彩色插画路线）" },
    structure: {
      cover: { style: "深蓝科幻写实全出血", subjectPos: "左-中", gaze: "仰视右上", titleLines: 3, titleStyle: "中文弯引号钩句+金黄爆点+白字，特粗黑体，压在下半部", hasAuthorityBadge: true, authority: "CORNELL UNIVERSITY 圆形红校徽", brandLogo: "右下金色月兔圆形标", watermark: false },
      innerHeader: { logo: "左上金色月兔~110px", en: "AI LIFE SCIENCE DISCOVERY", cn: "| AI生命科学发现", divider: "深绿细横线" },
      title: { lines: 3, color: "#17372C", redEllipsis: true, redUnderline: true, firstLineReusesCoverHook: true },
      mainVisual: { type: "彩色扁平插画双面板", left: "#DDF3EC 薄荷绿", right: "#FBE3E4 淡粉", scenes: ["脑-体轴：头/脑+食道/肺/胃+对话气泡", "进食实验：食物碗+锥形瓶+购物车"], cardTitle: "深色小标题+右上翻页圆点", disclaimer: "卡片底深墨绿条+白字免责" },
      decorations: { footerRabbit: "奔跑小月兔在页脚空白处", frame: "四角回纹细线", redMarks: "标题/正文数据处 2-5 处" },
      layout: { header: "3%", title: "13-27%", visual: "30-64%", body: "66-86%", footer: "88-98%", imageTextRatio: "约1:1", bodyFont: "30-34px 行距1.7-2.0", breathing: "宽松" },
      palette: { paper: "#F5EFD9", ink: "#17372C", gold: "#FFD400", cyan: "#00C2FF", red: "#B23A2E", mint: "#DDF3EC", pink: "#FBE3E4" },
      duration: 13.7, coverDur: 1.8, pageDur: 2.7, pages: 4
    } },
  { file: "ref_44.mp4", title: "恐狼复活计划：灭绝物种重生的新突破", platform: "抖音",
    metrics: { note: "用户上传的高质量参考片（深色数据卡路线）" },
    structure: {
      cover: { style: "深蓝科幻写实全出血", subjectPos: "中", titleLines: 3, titleStyle: "引号钩句+金黄爆点+白字，特粗黑体", brandLogo: "右下金色月兔", watermark: false },
      innerHeader: { logo: "左上金色月兔", en: "AI LIFE SCIENCE DISCOVERY", cn: "| AI生命科学发现" },
      title: { lines: 3, color: "#17372C", redEllipsis: true, redUnderline: true },
      mainVisual: { type: "深色数据仪表盘插画", bg: "#0E2A26", elements: ["KPI 大数字(14/-20/99.5%)", "柱状图", "环形/半环仪表", "进度条", "分栏列表"], highlight: "金黄+青色" },
      decorations: { footerRabbit: "页脚奔跑小月兔", frame: "四角回纹", redMarks: "标题/正文 2-5 处" },
      layout: { visual: "30-64%", body: "66-86%", breathing: "宽松", bodyFont: "30-34px" },
      palette: { paper: "#F5EFD9", ink: "#17372C", gold: "#E8B84B", cyan: "#00C2FF", red: "#B23A2E", darkPanel: "#0E2A26" },
      duration: 13.7, coverDur: 1.8, pages: 4
    } },
  { file: "ref_42.mp4", title: "脑机接口鸽子与无人机：AI 生命科学前沿", platform: "抖音",
    metrics: { note: "用户上传的高质量参考片（深色数据卡路线）" },
    structure: {
      cover: { style: "深蓝科幻写实全出血", subjectPos: "中", titleLines: 3, titleStyle: "引号钩句+金黄爆点+白字", brandLogo: "右下金色月兔", watermark: false },
      innerHeader: { logo: "左上金色月兔", en: "AI LIFE SCIENCE DISCOVERY", cn: "| AI生命科学发现" },
      title: { lines: 3, color: "#17372C", redEllipsis: true },
      mainVisual: { type: "深色数据仪表盘插画", bg: "#0E2A26", elements: ["KPI 大数字(100+/>10/20cm)", "柱状图", "环形仪表", "分栏"], highlight: "金黄+青色" },
      decorations: { footerRabbit: "页脚奔跑小月兔", frame: "四角回纹" },
      layout: { visual: "30-64%", body: "66-86%", breathing: "宽松" },
      palette: { paper: "#F5EFD9", ink: "#17372C", gold: "#E8B84B", cyan: "#00C2FF", red: "#B23A2E", darkPanel: "#0E2A26" },
      duration: 13.7, coverDur: 1.8, pages: 4
    } },
  { file: "ref_40.mp4", title: "AI 生命科学前沿资讯（参考片40）", platform: "抖音", metrics: { note: "用户上传参考片" },
    structure: { cover: { titleLines: 3, brandLogo: "右下金色月兔", watermark: false }, innerHeader: { logo: "左上金色月兔" }, title: { lines: 3, redEllipsis: true }, decorations: { footerRabbit: "页脚" }, palette: { paper: "#F5EFD9", ink: "#17372C", gold: "#E8B84B", red: "#B23A2E" }, duration: 13.7, pages: 4 } },
  { file: "ref_37.mp4", title: "AI 生命科学前沿资讯（参考片37）", platform: "抖音", metrics: { note: "用户上传参考片" },
    structure: { cover: { titleLines: 3, brandLogo: "右下金色月兔", watermark: false }, innerHeader: { logo: "左上金色月兔" }, title: { lines: 3, redEllipsis: true }, decorations: { footerRabbit: "页脚" }, palette: { paper: "#F5EFD9", ink: "#17372C", gold: "#E8B84B", red: "#B23A2E" }, duration: 13.7, pages: 4 } },
  { file: "ref_32.mp4", title: "AI 生命科学前沿资讯（参考片32）", platform: "抖音", metrics: { note: "用户上传参考片" },
    structure: { cover: { titleLines: 3, brandLogo: "右下金色月兔", watermark: false }, innerHeader: { logo: "左上金色月兔" }, title: { lines: 3, redEllipsis: true }, decorations: { footerRabbit: "页脚" }, palette: { paper: "#F5EFD9", ink: "#17372C", gold: "#E8B84B", red: "#B23A2E" }, duration: 13.7, pages: 4 } },
];

async function probe(videoPath) {
  try {
    const { stdout } = await exec("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate", "-show_entries", "format=duration", "-of", "json", videoPath], { windowsHide: true, timeout: 20000 });
    const j = JSON.parse(stdout); const s = (j.streams || [])[0] || {};
    const rate = s.avg_frame_rate || s.r_frame_rate || "0/1"; const [n, d] = rate.split("/").map(Number);
    return { width: +s.width || 0, height: +s.height || 0, fps: d ? Math.round(n / d) : 0, duration: +((j.format || {}).duration) || 0 };
  } catch { return {}; }
}

await mkdir(REFS, { recursive: true });
let index = [];
try { index = JSON.parse(await readFile(INDEX, "utf8")); } catch { index = []; }
let added = 0;
for (const seed of SEEDS) {
  if (index.some((r) => r.seedFile === seed.file)) continue;
  const vp = join(REFVIDEOS, seed.file);
  const objective = await probe(vp);
  index.push({
    id: "r_" + seed.file.replace(/\W/g, "").slice(-16),
    title: seed.title, platform: seed.platform, metrics: seed.metrics,
    isBenchmark: true, videoAssetId: "", frames: [],
    profile: { source: "rsi-decompose", objective, structure: seed.structure },
    seedFile: seed.file, createdAt: new Date().toISOString()
  });
  added++;
}
await writeFile(INDEX, JSON.stringify(index, null, 2), "utf8");
console.log(`RSI 基准库：新增 ${added} 条，共 ${index.length} 条 → ${INDEX}`);
