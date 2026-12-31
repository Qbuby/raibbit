// 组装脚本：把「爆料雷达」+「文案工坊（douyin-viral-news 技能）」+「视频工坊」合成单个 HTML
// 用法：node build.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, "src");
// 两个原型随仓库一起走（vendor/），克隆下来就能构建，不依赖个人机器的 Downloads
const RADAR_FILE = join(HERE, "vendor", "radar-prototype.html");
const STUDIO_FILE = join(HERE, "vendor", "studio-prototype.html");
const OUT = join(HERE, "dist", "ai-pipeline.html");

// 默认模型：工坊所有模型默认走 xAI Grok。
// API key 不从源码读——线上走服务端代理（/api/ai，key 只在服务器环境变量 RAIBBIT_AI_KEY）。
// 本机开发如需浏览器直连兜底，构建时设 RAIBBIT_BUILD_AI_KEY 环境变量即可（不会写进源码）。
const DEFAULT_LLM_BASE = "https://api.x.ai/v1";
const DEFAULT_LLM_MODEL = "grok-4.20-0309-non-reasoning";
const DEFAULT_IMG_MODEL = "grok-imagine-image-2.0";
const DEFAULT_LLM_KEY = process.env.RAIBBIT_BUILD_AI_KEY || "";

const radar = readFileSync(RADAR_FILE, "utf8");
const studio = readFileSync(STUDIO_FILE, "utf8");
const shellCss = readFileSync(join(SRC, "shell.css"), "utf8");
const themeCss = readFileSync(join(SRC, "theme-flow.css"), "utf8");
const shellHtml = readFileSync(join(SRC, "shell.html"), "utf8");
const shellJs = readFileSync(join(SRC, "shell.js"), "utf8");
const radarBridge = readFileSync(join(SRC, "radar-bridge.js"), "utf8");
const radarLayoutJs = readFileSync(join(SRC, "radar-layout.js"), "utf8");
const shellMusicJs = readFileSync(join(SRC, "shell-music.js"), "utf8");
const shellCoverJs = readFileSync(join(SRC, "shell-cover.js"), "utf8");
const shellAuthJs = readFileSync(join(SRC, "shell-auth.js"), "utf8");
const studioBridge = readFileSync(join(SRC, "studio-bridge.js"), "utf8");
const studioXaiPatch = readFileSync(join(SRC, "studio-xai-patch.js"), "utf8");
const studioAssetPatch = readFileSync(join(SRC, "studio-asset-patch.js"), "utf8");
const shellAssetsJs = readFileSync(join(SRC, "shell-assets.js"), "utf8");
const shellAnimJs = readFileSync(join(SRC, "shell-anim.js"), "utf8");
const animBlockHtml = readFileSync(join(SRC, "anim-block.html"), "utf8");
const musicPanelHtml = readFileSync(join(SRC, "music-panel.html"), "utf8");
const studioMusicPatch = readFileSync(join(SRC, "studio-music-patch.js"), "utf8");
const studioCoverPatch = readFileSync(join(SRC, "studio-cover-patch.js"), "utf8");
const coverPanelHtml = readFileSync(join(SRC, "cover-panel.html"), "utf8");
const aiProxyHook = readFileSync(join(SRC, "ai-proxy-hook.js"), "utf8");
const rsiBridge = readFileSync(join(SRC, "rsi-bridge.js"), "utf8");
const LOGO = `data:image/png;base64,${readFileSync(join(SRC, "bitboth-logo.png")).toString("base64")}`;
const LOGO_DARK = `data:image/png;base64,${readFileSync(join(SRC, "bitboth-logo-dark.png")).toString("base64")}`;
const MARK = `data:image/png;base64,${readFileSync(join(SRC, "bitboth-mark.png")).toString("base64")}`;
const MARK_DARK = `data:image/png;base64,${readFileSync(join(SRC, "bitboth-mark-dark.png")).toString("base64")}`;
const FAVICON = `data:image/png;base64,${readFileSync(join(SRC, "bitboth-favicon.png")).toString("base64")}`;
const PAY_QR = `data:image/png;base64,${readFileSync(join(SRC, "pay-qr.png")).toString("base64")}`;
const shellHtmlWithLogo = shellHtml.split("{{LOGO}}").join(LOGO).split("{{PAY_QR}}").join(PAY_QR);

/** 必须命中的替换：找不到就报错，绝不静默产出坏文件 */
function must(src, find, replace, label) {
  const n = src.split(find).length - 1;
  if (n !== 1) throw new Error(`[${label}] 期望命中 1 次，实际 ${n} 次：${find.slice(0, 70)}`);
  return src.replace(find, replace);
}
/** 正则版：必须恰好命中 1 次 */
function mustRe(src, re, replace, label) {
  const all = src.match(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"));
  if (!all || all.length !== 1) throw new Error(`[${label}] 期望命中 1 次，实际 ${all ? all.length : 0} 次`);
  return src.replace(re, replace);
}
/** 在标记的最后一次出现之前插入内容（用于挂到最外层 IIFE 的收尾之前） */
function insertBeforeLast(src, mark, content, label) {
  const at = src.lastIndexOf(mark);
  if (at === -1) throw new Error(`[${label}] 找不到标记：${mark}`);
  return src.slice(0, at) + content + "\n" + src.slice(at);
}
function slice(src, startMark, endMark, label, includeEnd = false) {  const a = src.indexOf(startMark);
  if (a === -1) throw new Error(`[${label}] 找不到起点：${startMark.slice(0, 60)}`);
  const b = src.indexOf(endMark, a);
  if (b === -1) throw new Error(`[${label}] 找不到终点：${endMark.slice(0, 60)}`);
  return src.slice(a, includeEnd ? b + endMark.length : b);
}
/** 全量替换，且必须至少命中一次 */
function repAll(src, find, replace, label) {
  if (!src.includes(find)) throw new Error(`[${label}] 找不到：${find.slice(0, 70)}`);
  return src.split(find).join(replace);
}
/** 界面固定文案里的表情符号（不含箭头 ↗ → 这类排版符号） */
const EMOJI_SRC = "[\\u{1F000}-\\u{1FAFF}\\u{2600}-\\u{27BF}\\u{2B00}-\\u{2BFF}\\u{2300}-\\u{23FF}\\u{FE0F}]";
const EMOJI_RE = new RegExp(EMOJI_SRC, "gu");
const EMOJI_TEST = new RegExp(EMOJI_SRC, "u");
/** 把一块多行标记压成单行（重排时只关心结构，不关心缩进） */
const oneLine = (s) => s.split("\n").map((l) => l.trim()).filter(Boolean).join(" ").replace(/\s+\/>/g, "/>");

/* ---------------------------------------------------------------- 雷达 */
let radarHead = slice(radar, '<script src="https://cdn.tailwindcss.com"', "</head>", "radarHead");
// 深色主题：把雷达的 Tailwind 配色令牌整体换成中性深色，避免逐类覆盖遗漏。
// 只改颜色值，不动任何逻辑；断言确保原原型配色没变（变了就构建失败，提示重新核对）。
radarHead = mustRe(radarHead,
  /obsidian: '#090f0e',\s*panel: '#101918',\s*card: '#152220',\s*line: '#243835',\s*gold: '#e0b765',\s*emeraldHi: '#42d6b6'/,
  "obsidian: '#0a0a0b', panel: '#141416', card: '#1b1b1e', line: '#2a2a2e', gold: '#f4f4f5', emeraldHi: '#6fcfb8'",
  "radar tailwind 配色令牌");

/**
 * 雷达页重排（参考 Google Flow）：页头 → 指令条 → 按需展开的设置 → AI 主编一行 → 筛选 → 结果。
 * 控件一律沿用原型的 id / data-*（脚本靠它们找元素），所以只搬位置、换外观，不新增逻辑。
 * 分段按钮的选中态是脚本整串改写 className 实现的，样式只能挂在 data-* 选择器上。
 */
function buildRadarBody() {
  // 重排只认这些钩子：原型里少一个就构建失败
  for (const hook of ["inpCustomKw", "btnScan", "scanSpinner", "scanBtnText", "chkStrictFilter", "chkAutoCurate",
    "sourceStatusBar", "btnAiCurate", "aiCurateStatusBox", "btnTranslateAll", "selSort", "btnLoadDemo",
    "cntCurated", "cntAll", "cntHigh", "cntB2b", "btnImportMd", "inpImportMdFile", "btnCustomRss", "cntCustomRss",
    "btnLlmSettings", "llmStatusDot", "btnExportMd", "inpStartDate", "inpEndDate"]) {
    if (radar.split(`id="${hook}"`).length !== 2) throw new Error(`[radar layout] 原型里的控件变了：${hook}`);
  }
  for (const attr of ['data-topic="both"', 'data-topic="bci"', 'data-topic="aibio"', 'data-days="3"', 'data-days="7"',
    'data-days="14"', 'data-days="30"', 'data-preset="viral"', 'data-preset="cn"', 'data-preset="evidence"', 'data-preset="all"',
    'data-filter="curated"', 'data-filter="all"', 'data-filter="high"', 'data-filter="b2b_hidden"']) {
    if (!radar.includes(attr)) throw new Error(`[radar layout] 原型里的分段按钮变了：${attr}`);
  }

  // 页头操作：从原型里原样取出来，只去掉表情、缩短文案、换成统一外观
  const actsStart = radar.indexOf('<button id="btnImportMd"');
  const actsEnd = radar.indexOf("</button>", radar.indexOf("导出当前列表")) + "</button>".length;
  if (actsStart === -1 || !radar.includes("导出当前列表")) throw new Error("[radar layout] 找不到页头操作按钮");
  let actions = radar.slice(actsStart, actsEnd);
  actions = repAll(actions, "📂 导入MD复筛", "导入 MD", "radar 导入MD");
  actions = repAll(actions, "➕ 自定义 RSS (", "RSS 源 (", "radar 自定义 RSS");
  actions = repAll(actions, "<span>⚙️ 大模型配置</span>", "<span>大模型</span>", "radar 大模型配置");
  actions = repAll(actions, "📥 导出当前列表", "导出列表", "radar 导出列表");
  actions = oneLine(actions.replace(/(<button[^>]*?)\s+class="[^"]*"/g, '$1 class="rd-act"'));

  // 信源阵营：四个分组原样搬进设置面板。最外层 grid 的开闭标签去掉，class 全部剥掉，
  // 只留输入框的 .src-chk（「信源方案」靠它成组勾选）
  const campsOpen = '<div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5 pt-2 border-t border-line/60">';
  let camps = slice(radar, campsOpen, "<!-- 实时抓取源状态指示条 -->", "radar camps").slice(campsOpen.length);
  camps = camps.replace(/\n\s*<\/div>\s*$/, "");
  if ((camps.match(/class="src-chk /g) || []).length !== 13) throw new Error("[radar layout] 信源阵营的勾选框数量变了");
  camps = oneLine(camps.replace(/<(?!input\b)([a-z]+)\s[^>]*?class="[^"]*"/g, "<$1").replace(EMOJI_RE, ""))
    .replace(/<!--.*?-->/g, "").replace(/阵营([ABCD])/g, "阵营 $1");

  return `
  <div class="rd-wrap">

    <!-- 页头：标题 + 一行说明，次要操作在右边 -->
    <div class="rd-head">
      <div>
        <h1 class="rd-title">爆料雷达</h1>
        <p class="rd-sub">AI 生命科学 × 脑机接口的全球情报。先严滤 B2B 公关水文与无关杂讯，再让大模型按四条铁律挑出 S / A 级真爆款。</p>
      </div>
      <div class="rd-actions">
        ${actions}
      </div>
    </div>

    <!-- 指令条：三个摘要 chip 展开设置，关键词直接填，右边是这一页唯一的主按钮 -->
    <section class="rd-bar">
      <div class="rd-bar-row">
        <button type="button" class="rd-chip" data-rdopen="1" title="展开赛道 / 时间 / 信源方案">赛道 <b data-rdsum="topic">—</b></button>
        <button type="button" class="rd-chip" data-rdopen="1" title="展开赛道 / 时间 / 信源方案">时间 <b data-rdsum="range">—</b></button>
        <button type="button" class="rd-chip" data-rdopen="1" title="展开赛道 / 时间 / 信源方案">信源 <b data-rdsum="src">—</b></button>
        <input id="inpCustomKw" type="text" class="rd-kw" placeholder="追加关键词，如 Neuralink / Wegovy / 猪肾" />
        <button id="btnScan" type="button" class="rd-primary">
          <span id="scanSpinner" class="hidden rd-spin"></span>
          <span id="scanBtnText">开始抓取</span>
        </button>
      </div>
      <div class="rd-bar-tools">
        <label class="rd-toggle" title="自动剔除 B2B 药企公关通稿、大象化石 / 气象等无关杂讯"><input id="chkStrictFilter" type="checkbox" checked /><span>严滤水文 / B2B</span></label>
        <label class="rd-toggle" title="抓完后自动让大模型挑出 S / A 级精选"><input id="chkAutoCurate" type="checkbox" checked /><span>抓完自动 AI 淘金</span></label>
        <button type="button" class="rd-more" data-rdopen="1">信源明细</button>
      </div>
    </section>

    <!-- 设置面板：默认收起 -->
    <section class="rd-settings" id="rdSettings" hidden>
      <div class="rd-set-grid">
        <div class="rd-set">
          <div class="rd-set-lbl">监测赛道</div>
          <div class="rd-seg rd-seg-3">
            <button type="button" data-topic="both" class="topic-btn bg-gold/20">双赛道融合</button>
            <button type="button" data-topic="bci" class="topic-btn">脑机接口</button>
            <button type="button" data-topic="aibio" class="topic-btn">AI 生命科学</button>
          </div>
        </div>
        <div class="rd-set">
          <div class="rd-set-lbl">时间范围<span class="rd-set-hint">点预设，或自己选起止日期</span></div>
          <div class="rd-seg rd-seg-6">
            <button type="button" data-days="3" class="day-preset">近 3 天</button>
            <button type="button" data-days="7" class="day-preset">近 7 天</button>
            <button type="button" data-days="30" class="day-preset">近 30 天</button>
            <button type="button" data-days="90" class="day-preset">近 3 个月</button>
            <button type="button" data-days="180" class="day-preset">近半年</button>
            <button type="button" data-days="365" class="day-preset bg-gold/20">近一年</button>
          </div>
          <div class="rd-dates">
            <input id="inpStartDate" type="date" class="rd-date" />
            <input id="inpEndDate" type="date" class="rd-date" />
          </div>
        </div>
        <div class="rd-set">
          <div class="rd-set-lbl">信源方案<span class="rd-set-hint">决定下面默认勾哪些阵营</span></div>
          <div class="rd-seg rd-seg-4">
            <button type="button" data-preset="viral" class="src-preset bg-gold/20">爆款发现</button>
            <button type="button" data-preset="cn" class="src-preset">中文热点</button>
            <button type="button" data-preset="evidence" class="src-preset">临床顶刊</button>
            <button type="button" data-preset="all" class="src-preset">全开</button>
          </div>
        </div>
      </div>
      <div class="rd-camps">${camps}</div>
    </section>

    <!-- 抓取时才出现的信源状态条 -->
    <div id="sourceStatusBar" class="rd-srcstatus hidden"></div>

    <!-- AI 主编：抓完料后的下一步，一行而不是横幅 -->
    <section class="rd-ai">
      <div>
        <h2>AI 主编淘金</h2>
        <p>抓完后让大模型按四条爆款铁律枪毙水文，直接输出 S / A 级精选榜、一句话反差与中文接梗。</p>
      </div>
      <button id="btnAiCurate" type="button" class="rd-secondary" disabled>AI 主编淘金</button>
    </section>
    <div id="aiCurateStatusBox" class="rd-ai-status hidden"></div>

    <!-- 筛选 -->
    <section class="rd-filters">
      <div class="rd-flts">
        <button type="button" data-filter="curated" class="flt-btn">AI 主编精选 <span id="cntCurated">0</span></button>
        <button type="button" data-filter="all" class="flt-btn bg-gold/20">全部 <span id="cntAll">0</span></button>
        <button type="button" data-filter="high" class="flt-btn">高潜 ≥65 <span id="cntHigh">0</span></button>
        <button type="button" data-filter="b2b_hidden" class="flt-btn">被降权 <span id="cntB2b">0</span></button>
      </div>
      <div class="rd-flt-tools">
        <button id="btnTranslateAll" type="button" class="rd-act" disabled>翻译前 12 条</button>
        <select id="selSort" class="rd-select">
          <option value="score">按爆款潜力</option>
          <option value="date">按发布时间</option>
        </select>
        <button id="btnLoadDemo" type="button" class="rd-act">示范样例</button>
      </div>
    </section>

    <!-- 情报卡片流 -->
    <section id="resultsGrid" class="grid grid-cols-1 md:grid-cols-2"></section>
  </div>`;
}
const radarBody = buildRadarBody();

let radarModals = slice(radar, "<!-- ==================== 弹窗 1", "<script>", "radarModals");
// 弹窗里的标题与按钮去掉表情、缩短（原本就是深色，配色不用动）
radarModals = repAll(radarModals, "➕ 自定义追加公开 RSS / RSSHub 爆料源", "自定义 RSS 源", "radar RSS 弹窗标题");
radarModals = repAll(radarModals, "⚙️ 接入大模型 API（AI 主编批量淘金 &amp; 深度拆解）", "接入大模型 API", "radar 大模型弹窗标题");
radarModals = repAll(radarModals, "🔌 测试连通性", "测试连通性", "radar 测试连通按钮");
radarModals = repAll(radarModals, "🤖 用大模型深度提炼摘要与角度", "深度摘要与角度", "radar 深度摘要按钮");
radarModals = repAll(radarModals, "📋 一键复制全文", "复制全文", "radar 复制全文按钮");
const radarScriptStart = radar.lastIndexOf("<script>");
const radarScriptEnd = radar.lastIndexOf("</script>");
let radarScript = radar.slice(radarScriptStart + "<script>".length, radarScriptEnd);

// 1) Toast 容器改名，避免和视频工坊撞 ID
radarScript = must(radarScript, 'const stack = $("toastStack");', 'const stack = $("radarToastStack");', "radar toast");
// 2) 每张情报卡加「送文案工坊」按钮
radarScript = must(
  radarScript,
  '<button type="button" data-act="script"',
  '<button type="button" data-act="workshop" data-id="${escapeHtml(it.id)}" class="px-3 py-1.5 rounded-lg bg-emeraldHi/15 hover:bg-emeraldHi/25 border border-emeraldHi/50 text-emeraldHi text-xs font-extrabold transition">✍️ 送文案工坊</button>\n                  <button type="button" data-act="script"',
  "radar workshop button"
);
// 3) 按钮点击 → 派发事件给外壳
radarScript = must(
  radarScript,
  'else if (actBtn.dataset.act === "script") openScriptModal(item);',
  'else if (actBtn.dataset.act === "script") openScriptModal(item);\n          else if (actBtn.dataset.act === "workshop") window.dispatchEvent(new CustomEvent("radar:toWorkshop", { detail: item }));',
  "radar workshop handler"
);
// 4) 桥接 API 挂到最外层 IIFE 末尾（脚本里可能有多个内层 IIFE 收尾，必须取最后一个）
radarScript = insertBeforeLast(radarScript, "    })();", radarBridge, "radar bridge");

// 5) 版面重排后的界面文案：按钮名去表情、缩短（脚本里恢复按钮文字的地方一起换）。
//    只动界面上的固定文案；信源名、关键词正则、示范内容不碰。
radarScript = repAll(radarScript, '$("scanBtnText").textContent = "🚀 第一步：多源抓取";', '$("scanBtnText").textContent = "开始抓取";', "radar 抓取按钮文案");
radarScript = repAll(radarScript, "`扫描 ${tasks.length} 组信源...`", "`抓取 ${tasks.length} 组信源…`", "radar 抓取中文案");
radarScript = repAll(radarScript, '"🧠 AI 主编一键淘金 (精选Top 10)"', '"AI 主编淘金"', "radar 淘金按钮文案");
radarScript = repAll(radarScript, '"🧠 AI 主编审稿淘金中..."', '"AI 主编淘金中…"', "radar 淘金中文案");
radarScript = repAll(radarScript, '"🤖 用大模型深度提炼摘要与角度"', '"深度摘要与角度"', "radar 深度摘要按钮文案");
radarScript = repAll(radarScript, '"🔌 测试连通性"', '"测试连通性"', "radar 测试连通按钮文案");
radarScript = repAll(radarScript, 'box.textContent = "⚠️ 请先填写', 'box.textContent = "请先填写', "radar 测试连通提示");
radarScript = repAll(radarScript,
  "还没有生成「🏆 AI 主编精选榜」，点击上方金色按钮 <strong>「🧠 AI 主编一键淘金」</strong> 即可从当前",
  "还没有生成精选榜。点上面的 <strong>「AI 主编淘金」</strong>，从当前", "radar 精选榜空提示");
// 提示语里引用的按钮名（这些文案在前面的替换里可能已经变过，用容错替换）
radarScript = radarScript.replace(/「[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{FE0F}]\s*/gu, "「");
radarScript = radarScript.split("AI 主编一键淘金 (精选Top 10)").join("AI 主编淘金");
radarScript = radarScript.split("AI 主编一键淘金").join("AI 主编淘金");
radarScript = radarScript.split("导入MD复筛").join("导入 MD");
radarScript = radarScript.split("第一步：抓取最新去噪情报").join("开始抓取");

// 6) 空状态：原来是一大块带三个彩色按钮的引导，换成一句说明 + 一个主按钮
radarScript = mustRe(radarScript,
  /if \(!state\.items\.length\) \{\s*grid\.innerHTML = `[\s\S]*?`;\s*return;\s*\}/,
  `if (!state.items.length) {
          grid.innerHTML = \`
            <div class="rd-empty md:col-span-2">
              <div class="rd-empty-ttl">还没有情报</div>
              <p class="rd-empty-sub">定好赛道、时间和信源，点「开始抓取」从全网拉最近的爆料；或者先看 4 条 S 级示范长什么样。</p>
              <div class="rd-empty-acts">
                <button type="button" data-empty-act="scan" class="rd-primary">开始抓取</button>
                <button type="button" data-empty-act="import" class="rd-act">导入 MD 复筛</button>
                <button type="button" data-empty-act="demo" class="rd-act">看示范样例</button>
              </div>
            </div>
          \`;
          return;
        }`,
  "radar empty state");

// 6.5) 时间范围放宽到近一年，并按范围放大各信源取数上限。
//      RSS 源只给最近几十条，放宽日期对它们收益有限；搜索型信源（Google News / GDELT / HN /
//      Europe PMC / ClinicalTrials）按时间范围检索，放宽后能真正多出内容。
radarScript = must(radarScript, "        setDatePreset(7);", "        setDatePreset(365);", "radar 默认时间范围");
radarScript = must(radarScript,
  '          btn.addEventListener("click", () => setDatePreset(Number(btn.dataset.days) || 7));',
  '          btn.addEventListener("click", () => setDatePreset(Number(btn.dataset.days) || 365));',
  "radar 预设点击兜底");
radarScript = must(radarScript,
  "      async function fetchRssGroup(feeds, startStr, endStr, topic, customKw, strictMode, maxPerFeed = 8) {",
  "      async function fetchRssGroup(feeds, startStr, endStr, topic, customKw, strictMode, maxPerFeed = 8) {\n" +
  "        // 时间范围放宽后，每源 4–8 条会成为瓶颈：按范围大小放大上限（最多 60）\n" +
  "        const spanDays = Math.max(1, Math.round((new Date(endStr) - new Date(startStr)) / 86400000));\n" +
  "        maxPerFeed = Math.max(maxPerFeed, Math.min(60, Math.round(8 + spanDays / 6)));",
  "radar RSS 取数上限");
radarScript = must(radarScript, "&hitsPerPage=10`;", "&hitsPerPage=40`;", "radar HN 条数");
radarScript = must(radarScript, "&mode=ArtList&maxrecords=18&", "&mode=ArtList&maxrecords=60&", "radar GDELT maxrecords");
radarScript = must(radarScript, "&resultType=core&pageSize=12&", "&resultType=core&pageSize=40&", "radar EuropePMC 条数");
radarScript = must(radarScript, "&sort=LastUpdatePostDate:desc&pageSize=10&", "&sort=LastUpdatePostDate:desc&pageSize=40&", "radar ClinicalTrials 条数");
radarScript = must(radarScript,
  '        return arts.filter((a) => !strictMode || isStrictOnTopic(a.title || "", topic, customKw)).slice(0, 12).map((a, idx) => {',
  '        return arts.filter((a) => !strictMode || isStrictOnTopic(a.title || "", topic, customKw)).slice(0, 40).map((a, idx) => {',
  "radar GDELT 截断");
radarScript = must(radarScript,
  "        }).slice(0, 10).map((it, idx) => normalizeItem({",
  "        }).slice(0, 30).map((it, idx) => normalizeItem({",
  "radar Reddit 条数");
radarScript = must(radarScript,
  ".slice(0, 10).map((p, idx) => normalizeItem({",
  ".slice(0, 30).map((p, idx) => normalizeItem({",
  "radar bioRxiv 条数");

// 7) 情报卡片与状态行里的表情去掉（这一段只有界面模板，没有信源名 / 关键词）
{
  const a = radarScript.indexOf("function renderCards() {");
  const b = radarScript.indexOf("13. 单条爆料", a);
  if (a === -1 || b === -1) throw new Error("[radar cards] 找不到 renderCards 区间");
  radarScript = radarScript.slice(0, a) + radarScript.slice(a, b).replace(EMOJI_RE, "") + radarScript.slice(b);
}
radarScript = radarScript.replace(/(\.innerHTML = \s*`)([^\n`]*)(`)/g, (m, lead, body, end) =>
  EMOJI_TEST.test(body) ? lead + body.replace(EMOJI_RE, "").replace(/^\s+/, "") + end : m);
radarScript = repAll(radarScript, ">✅ ${escapeHtml(name)} (", ">${escapeHtml(name)} (", "radar 信源状态徽标");
radarScript = repAll(radarScript, ">⚠️ ${escapeHtml(name)} 受限<", ">${escapeHtml(name)} 受限<", "radar 信源受限徽标");

// 默认模型：雷达 / 文案工坊共用的 state.llm 默认走 xAI Grok（含 key）。
// localStorage 有用户自己保存过的配置时仍以用户配置为准（safeGet 读到非空即用用户的）。
radarScript = must(radarScript,
  '          baseUrl: safeGet("radar_llm_base", ""),',
  `          baseUrl: safeGet("radar_llm_base", "${DEFAULT_LLM_BASE}"),`,
  "radar llm base default");
radarScript = must(radarScript,
  '          model: safeGet("radar_llm_model", "deepseek-chat"),',
  `          model: safeGet("radar_llm_model", "${DEFAULT_LLM_MODEL}"),`,
  "radar llm model default");
radarScript = must(radarScript,
  '          apiKey: safeGet("radar_llm_key", "")',
  `          apiKey: safeGet("radar_llm_key", "${DEFAULT_LLM_KEY}")`,
  "radar llm key default");
// 保存时留空的兜底也改成 grok，避免用户清空模型名后回落到 deepseek
radarScript = repAll(radarScript, '($("inpLlmModel").value || "deepseek-chat")', `($("inpLlmModel").value || "${DEFAULT_LLM_MODEL}")`, "radar llm save fallback");
// S 级角标：金色渐变 → 白色胶囊（主题里 gold 已是白色，渐变里的 amber 还是黄的）
radarScript = repAll(radarScript, "bg-gradient-to-r from-amber-300 to-gold text-obsidian", "bg-gold text-obsidian", "radar S 级角标");
radarScript = repAll(radarScript, "bg-obsidian/95 border border-gold/35 flex flex-col gap-1.5", "bg-obsidian/95 border border-line flex flex-col gap-1.5", "radar 拆解块描边");

/* ---------------------------------------------------------------- 视频工坊 */
const studioStyle = slice(studio, "<style>", "</style>", "studioStyle", true);
const studioBody = slice(studio, '<div class="studio-shell">', "<!-- 原生 MP4 不支持时的友好兜底弹窗 -->", "studioBody");
const studioTail = slice(studio, "<!-- 原生 MP4 不支持时的友好兜底弹窗 -->", "<script>", "studioTail");

/* ---- 注入「审核台」标签（按钮必须在工坊脚本执行前就存在，才能被它的 tab 绑定接住）---- */
const reviewPane = readFileSync(join(SRC, "review-pane.html"), "utf8");
const studioBodyReview = must(
  must(
    must(
      must(
        studioBody,
        '<nav class="tabs-bar">',
        '<nav class="tabs-bar">\n          <button class="tab-btn" data-tab="review" id="tabBtnReview">审核台</button>',
        "review tab button"
      ),
      '<div class="tabs-scroll">',
      `<div class="tabs-scroll">\n${reviewPane}`,
      "review pane"
    ),
    '<div class="brand-emblem">命</div>',
    `<img class="brand-emblem" src="${MARK}" alt="孢子AI" />`,
    "studio brand emblem"
  ),
  '<span class="brand-title">AI生命科学分享 · 顶刊母版视频工坊 — 寿命改写与DNA先天剧本专题</span>',
  '<span class="brand-title">孢子AI</span>',
  "studio brand title"
);
// 「代码动画」折叠条：放在「编辑当前幕」的上传区之后、主题视觉切换之前
const COVER_ANCHOR = '<div id="tab-cover" class="tab-pane">';
let studioBodyWithCover = must(
  studioBodyReview,
  COVER_ANCHOR,
  COVER_ANCHOR + "\n" + coverPanelHtml.trimEnd(),
  "cover panel"
);
const MUSIC_ANCHOR = "<!-- ==================== TAB 4: 🎵 音频与导出 ==================== -->";
let studioBodyWithMusic = must(
  studioBodyWithCover,
  MUSIC_ANCHOR,
  musicPanelHtml.trimEnd() + "\n\n          " + MUSIC_ANCHOR,
  "music panel"
);
const ANIM_ANCHOR = "<!-- 一键切换本幕主题视觉或 8 位 AI/科技名人开源视频直链 -->";
let studioBodyPatched = must(
  studioBodyWithMusic,
  ANIM_ANCHOR,
  `${animBlockHtml.trimEnd()}\n\n              ${ANIM_ANCHOR}`,
  "anim block"
);
// 顶栏与标签：去表情、缩短标签，压成一条安静的工具条。只动文案，id 与逻辑不变
{
  const SHORT = [
    ["批量导入MP4/图", "批量导入"], ["导入定稿底图", "导入底图"], ["复制45s口播稿", "复制口播稿"],
    ["保存工程JSON", "保存 JSON"], ["导出当前PNG", "导出 PNG"], ["批量导出3张PNG", "批量导出 PNG"],
    ["导出SRT字幕", "导出 SRT"], ["导出 MP4 视频", "导出 MP4"], ["GIF贴图", "GIF 贴图"],
    ["批量导出3张PNG", "批量导出 PNG"], ["导入工程", "导入工程"]
  ];
  const strip = (src, from, to, label) => {
    const a = src.indexOf(from);
    const b = src.indexOf(to, a);
    if (a === -1 || b === -1) throw new Error(`[${label}] 找不到区间`);
    let mid = src.slice(a, b).replace(EMOJI_RE, "");
    for (const [f, t] of SHORT) mid = mid.split(f).join(t);
    return src.slice(0, a) + mid + src.slice(b);
  };
  let body = strip(studioBodyPatched, '<header class="topbar">', '<main class="workspace">', "studio 顶栏");
  body = strip(body, '<nav class="tabs-bar">', "</nav>", "studio 标签栏");
  // 播控按钮：▶ / ⏮ / ◀ 在 U+25xx 段，不在 EMOJI_RE 里，单独替换
  body = body
    .split("▶ 播放/暂停").join("播放 / 暂停")
    .split("⏮ 从头重播").join("从头重播")
    .split("◀ 上一幕").join("上一幕")
    .split("下一幕 ▶").join("下一幕")
    .split("📐 视频号安全区").join("安全区");
  studioBodyPatched = body;
}
const studioScriptStart = studio.lastIndexOf("<script>");
const studioScriptEnd = studio.lastIndexOf("</script>");
let studioScript = studio.slice(studioScriptStart + "<script>".length, studioScriptEnd);
// 「轮播」标签的数量是脚本每次重排时写回去的
studioScript = studioScript.replace(EMOJI_RE, "").replace(/\s+轮播 \(/g, "轮播 (");
studioScript = studioScript.split('"▶ 播放/暂停"').join('"播放 / 暂停"');

studioScript = must(studioScript, '$("toastStack")', '$("studioToastStack")', "studio toast");

/* ---- 补丁：xAI 生图适配（size 被拒 -> aspect_ratio + resolution）---- */
// 1) 插入适配函数
studioScript = must(
  studioScript,
  "      function agentExtractImage(resp) {",
  studioXaiPatch + "      function agentExtractImage(resp) {",
  "xai helpers"
);
// 2) 测试连接：整段替换，原版写死 size:"1024x1024"
studioScript = mustRe(
  studioScript,
  /async function agentTestImage\(\) \{[\s\S]*?\n      \}\n/,
  `async function agentTestImage() {
        agentReadUI();
        if (!agentCfg.imgBase || !agentCfg.imgKey || !agentCfg.imgModel) { showToast("请先填写生图 Base URL / Key / 模型名", "err"); return; }
        agentLogClear();
        agentLog("info", "正在测试生图模型连接（会计费一次最小出图）…");
        try {
          const body = agentBuildImageBody("a single red dot on white background", "1024x1024");
          agentLog("info", agentIsXaiImage()
            ? "检测到 xAI 接口：改用 aspect_ratio=" + body.aspect_ratio + " / resolution=" + body.resolution + "（不发送 size）"
            : "使用 OpenAI 兼容参数 size=" + body.size);
          const resp = await agentFetchJson(agentJoinUrl(agentCfg.imgBase, "/images/generations"),
            { Authorization: "Bearer " + agentCfg.imgKey }, body, null);
          const has = !!agentExtractImage(resp);
          agentLog(has ? "ok" : "err", has ? "生图连接成功，已收到图片数据。" : "连接成功但响应中没有图片字段。");
          showToast(has ? "生图模型连接成功" : "响应异常", has ? "ok" : "err");
        } catch (e) {
          agentLog("err", "连接失败：" + (e && e.message ? e.message : e));
          showToast("连接失败：" + agentErrBrief(e), "err");
        }
      }
`,
  "xai test fn"
);
// 2.5) 封面生成：xAI /images/edits + 参考图助手
studioScript = insertBeforeLast(studioScript, "    })();", studioCoverPatch + "\n", "cover engine patch");
// 3) 封面生成：请求体改走适配函数
studioScript = mustRe(
  studioScript,
  /const body = \{ model: agentCfg\.imgModel, prompt: p, n: 1, size: agentCfg\.imgSize \};\s*\n\s*if \(agentCfg\.imgExtra\) \{\s*\n\s*try \{ Object\.assign\(body, JSON\.parse\(agentCfg\.imgExtra\)\); \}\s*\n\s*catch \(e\) \{ throw new Error\("附加请求参数不是合法 JSON"\); \}\s*\n\s*\}/,
  "const body = agentBuildImageBody(p);",
  "xai cover body"
);
// 4) 封面失败的 toast 带上真实原因
studioScript = must(
  studioScript,
  'showToast("封面生成失败", "err");',
  'showToast("封面生成失败：" + agentErrBrief(e), "err");',
  "xai cover toast"
);

/* ---- 补丁：素材入口入库 + 资产恢复 + 修工坊存量问题 ---- */
// A) saveProjectJson 支持「只取 payload 不下载」，工程才能存到服务端
studioScript = must(studioScript, "function saveProjectJson() {", "function saveProjectJson(returnOnly) {", "saveProjectJson signature");
studioScript = must(
  studioScript,
  '          const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });',
  '          if (returnOnly) return payload;\n          const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });',
  "saveProjectJson returnOnly"
);
// B) 用户可编辑的字段插 innerHTML 前必须转义（customClips / slides 都能从工程 JSON 注入）
studioScript = must(
  studioScript,
  "<strong>${icon} ${clip.label}</strong>",
  "<strong>${icon} ${escapeHtml(clip.label)}</strong>",
  "escape customClips label"
);
studioScript = must(
  studioScript,
  '<span class="sr-name">${sl.srcName || sl.name}</span>',
  '<span class="sr-name">${escapeHtml(sl.srcName || sl.name)}</span>',
  "escape slide name"
);
// C) 载入工程时真正释放旧视频节点（原版只 pause，hiddenVideoPool 会一直泄漏）
studioScript = must(
  studioScript,
  `              state.slides.forEach((s) => {
                const v = getActiveVideoEl(s);
                if (v) try { v.pause(); } catch (e) {}
              });`,
  `              state.slides.forEach((s) => {
                const v = getActiveVideoEl(s);
                if (v) try { v.pause(); } catch (e) {}
                if (s.videoEl) { try { disposeVideoEl(s.videoEl); } catch (e) {} s.videoEl = null; }
                if (s.remoteVideoEl) { try { disposeVideoEl(s.remoteVideoEl); } catch (e) {} s.remoteVideoEl = null; }
              });`,
  "dispose old videos on load"
);
// D) 素材入口包装（必须早于任何用户交互，且晚于函数声明）
studioScript = must(
  studioScript,
  "      function boot() {",
  studioAssetPatch + "      function boot() {",
  "asset hook wrappers"
);
// E) 轮播队列的角标：这一幕播的是代码动画（raea 渲染的 MP4）时标出来
studioScript = must(
  studioScript,
  '          if (sl.mediaType === "video" && sl.videoEl) statusBadge = `<span class="sr-badge-vid">本地MP4</span>`;',
  '          if (sl.mediaType === "video" && sl.videoEl && sl.raea && sl.srcName === sl.raea.assetName) statusBadge = `<span class="sr-badge-anim">代码动画</span>`;\n          else if (sl.mediaType === "video" && sl.videoEl) statusBadge = `<span class="sr-badge-vid">本地MP4</span>`;',
  "anim badge"
);

/* ---- 开源配乐文件模式：把方法塞进 audioEngine + 让合成器在 file 模式让位 ---- */
studioScript = must(
  studioScript,
  "        sched(step, t) {",
  studioMusicPatch + "        sched(step, t) {",
  "music engine methods"
);
studioScript = must(
  studioScript,
  '          if (state.bgmStyle === "none") return;',
  '          if (state.bgmStyle === "none" || state.bgmStyle === "file") return;',
  "music sched bypass"
);
studioScript = must(
  studioScript,
  `        async startBgm(offSec = 0) {
          await this.init();
          this.stopBgm();
          if (!this.ctx || state.bgmStyle === "none") return;`,
  `        async startBgm(offSec = 0) {
          await this.init();
          this.stopBgm();
          if (!this.ctx || state.bgmStyle === "none") return;
          if (state.bgmStyle === "file") {
            if (this.currentFileBgm) await this.setFileBgm(this.currentFileBgm);
            if (this.fileBgmEl) {
              try { this.fileBgmEl.currentTime = Math.max(0, Number(offSec) || 0) % (Number.isFinite(this.fileBgmEl.duration) && this.fileBgmEl.duration > 0 ? this.fileBgmEl.duration : 1e6); } catch (e) {}
              this.fileBgmEl.play().catch(() => {});
            }
            return;
          }`,
  "music startBgm"
);
studioScript = must(
  studioScript,
  `        stopBgm() {
          this.running = false;
          if (this.timer) { clearInterval(this.timer); this.timer = null; }
        }`,
  `        stopBgm() {
          this.running = false;
          if (this.timer) { clearInterval(this.timer); this.timer = null; }
          if (this.fileBgmEl) { try { this.fileBgmEl.pause(); } catch (e) {} }
        }`,
  "music stopBgm"
);
// 让外部面板能触到引擎与配乐状态（挂到 StudioBridge 上）
// 导出规格默认对齐参考片：1080×1920 / 60fps / 12Mbps（用户仍可在面板改，不自动导出）
studioScript = must(studioScript, "        exportFps: 30,", "        exportFps: 60,", "export fps default");

// 默认模型：工坊 AI 面板的文本模型与生图模型默认走 xAI Grok（含 key）。
// remember=false 时不落盘，所以每次打开都是 grok 默认；用户主动保存过则以其配置为准。
studioScript = must(studioScript,
  `        textBase: "", textKey: "", textModel: "",`,
  `        textBase: "${DEFAULT_LLM_BASE}", textKey: "${DEFAULT_LLM_KEY}", textModel: "${DEFAULT_LLM_MODEL}",`,
  "agent text cfg default");
studioScript = must(studioScript,
  `        imgBase: "", imgKey: "", imgModel: "gpt-image-1",`,
  `        imgBase: "${DEFAULT_LLM_BASE}", imgKey: "${DEFAULT_LLM_KEY}", imgModel: "${DEFAULT_IMG_MODEL}",`,
  "agent img cfg default");
// 代理模式下前端 imgKey 为空（key 只在服务器环境变量），放行生图的 key 守卫；拦截器会把请求改道 /api/ai/image。
studioScript = repAll(studioScript,
  "!agentCfg.imgBase || !agentCfg.imgKey || !agentCfg.imgModel",
  "(!agentCfg.imgBase || !agentCfg.imgModel) || (!agentCfg.imgKey && !window.__AI_CONFIGURED)",
  "agent img key guard proxy");

studioScript = insertBeforeLast(studioScript, "    })();", studioBridge, "studio bridge");

/* ---------------------------------------------------------------- 外壳 HTML 拆分 */
const shellSplit = shellHtmlWithLogo.indexOf("<!-- ==================== 视图 2");
const shellModalSplit = shellHtmlWithLogo.indexOf("<!-- ==================== 弹窗：素材库 / 工程");
if (shellSplit === -1) throw new Error("shell.html 里找不到视图 2 的分隔注释");
if (shellModalSplit === -1) throw new Error("shell.html 里找不到弹窗的分隔注释");
const shellTopbar = shellHtmlWithLogo.slice(0, shellSplit);
const shellCopyView = shellHtmlWithLogo.slice(shellSplit, shellModalSplit);
const shellModals = shellHtmlWithLogo.slice(shellModalSplit);

/* ---------------------------------------------------------------- 组装 */
const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>孢子AI</title>
  <link rel="icon" type="image/png" href="${FAVICON}" />
${radarHead}
  ${studioStyle}
  <style>
${shellCss}
${themeCss}
  </style>
</head>
<body>
  <!-- 两个模块各自的 Toast 栈（放在 body 顶层，任意视图都能弹） -->
  <div id="radarToastStack" class="fixed top-16 left-1/2 -translate-x-1/2 z-[100] flex flex-col gap-2 pointer-events-none max-w-[92vw]"></div>
  <div id="studioToastStack" class="toasts"></div>

${shellTopbar}

  <!-- ==================== 视图 1：爆料雷达 ==================== -->
  <div id="view-radar" class="app-view active bg-obsidian text-slate-100 font-sans antialiased">
${radarBody}
  </div>

${shellCopyView}

  <!-- ==================== 视图 3：视频工坊 ==================== -->
  <div id="view-video" class="app-view">
${studioBodyPatched}
  </div>

  <!-- ==================== 弹窗（body 顶层，跨视图可用） ==================== -->
  <div id="radar-modals-wrap">
${radarModals}
  </div>
${studioTail}
${shellModals}

  <!-- ==================== 脚本 0：AI 代理（key 留服务端） ==================== -->
  <script>${aiProxyHook}</script>

  <!-- ==================== 脚本 1：爆料雷达 ==================== -->
  <script>${radarScript}</script>

  <!-- ==================== 脚本 2：视频工坊 ==================== -->
  <script>${studioScript}</script>

  <!-- ==================== 脚本 3：外壳 + 文案工坊 ==================== -->
  <script>
${shellJs}
  </script>

  <!-- ==================== 脚本 4：素材库 + 工程 ==================== -->
  <script>
${shellAssetsJs}
  </script>

  <!-- ==================== 脚本 5：代码动画（raea） ==================== -->
  <script>
${shellAnimJs}
  </script>

  <!-- ==================== 脚本 6：雷达版面（指令条摘要 / 设置展开） ==================== -->
  <script>
${radarLayoutJs}
  </script>

  <!-- ==================== 脚本 7：开源配乐库（Wikimedia Commons） ==================== -->
  <script>
${shellMusicJs}
  </script>

  <!-- ==================== 脚本 8：封面生成 + 参考图 ==================== -->
  <script>
${shellCoverJs}
  </script>

  <!-- ==================== 脚本 9：账号 · 积分 · 联盟勋章 · 任务大厅 ==================== -->
  <script>
${shellAuthJs}
  </script>

  <!-- ==================== 脚本 10：RSI 对标桥 ==================== -->
  <script>
${rsiBridge}
  </script>
</body>
</html>
`;

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, html, "utf8");

// 新版工作台（原型界面 + 真实后端接入）：dist/workbench.html
const wbTpl = readFileSync(join(SRC, "workbench.html"), "utf8");
const wbApp = ["film.js","workbench-app.js"].map(f=>readFileSync(join(SRC,f),"utf8")).join("\n");
let wbHtml = wbTpl.replace("<!--WB_APP-->", () => `<script>\n${wbApp}\n</script>`);
wbHtml = wbHtml.split("{{LOGO_DARK}}").join(LOGO_DARK)
  .split("{{LOGO}}").join(LOGO)
  .split("{{MARK_DARK}}").join(MARK_DARK)
  .split("{{MARK}}").join(MARK)
  .split("{{FAVICON}}").join(FAVICON)
  .split("{{PAY_QR}}").join(PAY_QR);
writeFileSync(join(HERE, "dist", "workbench.html"), wbHtml, "utf8");
console.log(`✅ 已生成 ${join(HERE, "dist", "workbench.html")}`);

const kb = (Buffer.byteLength(html, "utf8") / 1024).toFixed(1);
console.log(`✅ 已生成 ${OUT}`);
console.log(`   体积 ${kb} KB ｜ 雷达脚本 ${(radarScript.length / 1024).toFixed(1)} KB ｜ 工坊脚本 ${(studioScript.length / 1024).toFixed(1)} KB ｜ 外壳 ${((shellJs.length + shellAssetsJs.length + shellAnimJs.length + radarLayoutJs.length + shellMusicJs.length + shellCoverJs.length + shellAuthJs.length) / 1024).toFixed(1)} KB`);
