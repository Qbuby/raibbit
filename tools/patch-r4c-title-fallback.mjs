// 第 4 轮补丁 c（幂等，可重复跑）：文案生成阶段加「标题 + 数据卡」校验（只改 src/shell.js）
// 数字：标题和数据卡里的数字必须能在原文里找到（中文数字两边都折算；个位数和分数不查）；
// 跑题：标题与原文的二字组合重合率低于 0.12 判跑题（不分词）；问题并入每轮的 gaps（现有 plBuildFeedback 变成下一轮反馈，轮数不变）；
// 兜底：最后一轮仍不过 → 选中的标题换成原标题、查不到数字的那一页数据卡置空（改的是模型原始结果，apply 之前）；
// 提示词：「具名机构 + 数字」那条规则旁加两句（机构和数字必须出自原文；范例只是格式示范）。
// 新函数块在 tools/r4c-ground.block.js，插在「跨页数字去重 end」标记之前（现有测试按标记截取，会一并截到）。
// 锚点必须恰好出现一次，否则不动文件、直接报错（退出码 2）；动手前把 src/shell.js 备份到 tools/fixtures/shell.before-r4c.js（已有就不覆盖）。
// 环境变量 R4C_ROOT 可指向别的目录（自测用）。改完要 node build.mjs 重建 dist/ai-pipeline.html（本补丁不碰 dist，也不部署）。
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = (process.env.R4C_ROOT || "D:/program/raibbit").replace(/\\/g, "/").replace(/\/+$/, "") + "/";
const log = [];
const blk = (name) => readFileSync(join(HERE, name), "utf8").replace(/\r\n/g, "\n").replace(/\n$/, "");

const FILE = ROOT + "src/shell.js";
const BACKUP = ROOT + "tools/fixtures/shell.before-r4c.js";
const raw = readFileSync(FILE, "utf8");
const crlf = (raw.match(/\r\n/g) || []).length * 2 > (raw.match(/\n/g) || []).length;
let s = raw.replace(/\r\n/g, "\n");

const PROMPT_ANCHOR = "- 必须含 ≥1 个具体数字或金额（百亿/9.6%/365 天等），数字来自事实，不得编。";
const PROMPT_ADD = [
  "- 标题里的机构名和数字必须出自本次爆料原文：原文里没有的机构、数字一律不写，不要编；原文没有数字就不必硬凑，用定性说法代替。",
  "- 提示词里所有范例（康奈尔大学、活电脑、恐狼幼崽、Colossal 公司等）里的机构、人名、数字只是格式示范，不得搬到不相关的文章里；换了选题就换成本篇原文里的机构和数字。"
];
const EDITS = [
  {
    label: "函数块（插在「跨页数字去重 end」标记之前）",
    from: "  /* ---- 跨页数字去重 end ---- */",
    to: () => "\n" + blk("r4c-ground.block.js") + "\n  /* ---- 跨页数字去重 end ---- */",
    done: "function plGroundCheck("
  },
  {
    label: "生成循环：每轮校验；最后一轮仍不过 → 兜底",
    from: "        plEnforceTitles(obj, item); // 标题公式：能确定性修的先修（引号热词 / 情绪词）\n        applyModelResult(obj);",
    to: [
      "        plEnforceTitles(obj, item); // 标题公式：能确定性修的先修（引号热词 / 情绪词）",
      "        // r4c：标题 / 数据卡的数字必须出自原文、标题不能跑题——问题并入下面的 gaps（现有 plBuildFeedback 变成下一轮反馈）；",
      "        //      最后一轮仍不过 → 兜底：选中的标题换成原标题、查不到数字的数据卡置空。改的是模型原始结果（apply 之前），DOM 与 store 自然一致",
      "        const gnd = plGroundCheck(obj, item);",
      "        const gndFb = round >= RSI_ROUNDS ? plGroundFallback(obj, item, gnd) : null;",
      "        applyModelResult(obj);"
    ].join("\n"),
    done: "const gnd = plGroundCheck(obj, item);"
  },
  {
    label: "gaps 并入校验结果（最后一轮兜底过的不再算差距）",
    from: "const gaps = [...plTitleGap(), ...plNumberGap(round), ...(rsiResult.gaps || [])].slice(0, 8);",
    to: "const gaps = [...plTitleGap(), ...(plGroundNote(gndFb) ? [] : gnd.gaps), ...plNumberGap(round), ...(rsiResult.gaps || [])].slice(0, 8);",
    done: "...(plGroundNote(gndFb) ? [] : gnd.gaps)"
  },
  {
    label: "状态栏提示兜底了什么",
    from: "setNote(\"scan\", `高危 ${scan.high} 项 · 对标差距 ${gaps.length} 条`);",
    to: "setNote(\"scan\", `高危 ${scan.high} 项 · 对标差距 ${gaps.length} 条${plGroundNote(gndFb)}`);",
    done: "${plGroundNote(gndFb)}"
  },
  {
    label: "提示词：具名机构 + 数字那条规则旁加两句",
    from: PROMPT_ANCHOR,
    to: PROMPT_ANCHOR + "\n" + PROMPT_ADD.join("\n"),
    done: PROMPT_ADD[0]
  }
];

// 提示词是反引号模板：新增文字不能含反引号、${、反斜杠、英文双引号
if (/[`\\"]|\$\{/.test(PROMPT_ADD.join("\n"))) { console.log("ABORT: prompt text contains a forbidden character; no file was touched"); process.exit(3); }

const problems = [];
const pending = [];
for (const e of EDITS) {
  if (s.includes(e.done)) { log.push("skip  " + e.label); continue; }
  const c = s.split(e.from).length - 1;
  if (c !== 1) { problems.push((c === 0 ? "MISS  " : "AMBIG ") + e.label + (c > 1 ? " x" + c : "")); continue; }
  pending.push(e);
}
if (problems.length) {
  console.log(log.concat(problems).join("\n"));
  console.log("ABORT: every anchor must match exactly once; no file was touched");
  process.exit(2);
}
for (const e of pending) {
  const to = typeof e.to === "function" ? e.to() : e.to;
  s = s.replace(e.from, () => to);
  log.push("ok    " + e.label);
}
try { new Function(s); log.push("syntax ok src/shell.js"); } catch (err) {
  console.log(log.join("\n"));
  console.log("ABORT: syntax error after patch, no file was touched: " + err.message);
  process.exit(3);
}
if (pending.length) {
  if (!existsSync(BACKUP)) { mkdirSync(dirname(BACKUP), { recursive: true }); copyFileSync(FILE, BACKUP); log.push("backup " + BACKUP); }
  else log.push("backup exists, kept " + BACKUP);
  writeFileSync(FILE, crlf ? s.replace(/\n/g, "\r\n") : s, "utf8");
  log.push("saved src/shell.js changed=true crlf=" + crlf);
} else {
  log.push("saved src/shell.js changed=false (already patched)");
}
console.log(log.join("\n"));
