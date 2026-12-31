/**
 * 补丁：保证雷达每天都能补满 + 让「每天新增」在任务大厅一眼可见。
 *  1) tools/radar-daily.mjs：优先抓近 DAYS 天的新料，不够就放宽到 MAX_DAYS（默认 14 天）补满，
 *     避免某天新闻源更新少导致当天 0 条。
 *  2) src/shell-auth.js：任务卡显示「发布到大厅的时间」（今天/昨天到分钟），标题栏显示「今天新增 N 个」。
 * 每处替换都断言只出现一次；对不上就整体不写盘。
 * 用法：node tools/patch-radar-daily.mjs [--check]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHECK = process.argv.includes("--check");

const PATCHES = [
  {
    file: "tools/radar-daily.mjs",
    edits: [
      [
        'const DAYS = Math.max(1, Number(process.env.RADAR_DAYS) || 2);',
        'const DAYS = Math.max(1, Number(process.env.RADAR_DAYS) || 2);\n'
        + '/** 近 DAYS 天的新料不够补满时，放宽到这个天数兜底——保证「每天新增」不会因为某天新闻源更新少而断档 */\n'
        + 'const MAX_DAYS = Math.max(DAYS, Number(process.env.RADAR_MAX_DAYS) || 14);',
      ],
      [
        '  // 2) 赛道过滤 + 日期过滤\n'
        + '  const filtered = all.filter((x) => onTopic(x.title + " " + x.summary) && withinDays(x.date, DAYS));\n'
        + '  log("赛道+日期过滤后", filtered.length, "条");',
        '  // 2) 赛道过滤；日期分两档：优先近 DAYS 天的新料，不够再放宽到 MAX_DAYS 补满\n'
        + '  const onTopicAll = all.filter((x) => onTopic(x.title + " " + x.summary));\n'
        + '  const byDateDesc = (a, b) => String(b.date).localeCompare(String(a.date));\n'
        + '  const recent = onTopicAll.filter((x) => withinDays(x.date, DAYS)).sort(byDateDesc);\n'
        + '  const wider = onTopicAll.filter((x) => !withinDays(x.date, DAYS) && withinDays(x.date, MAX_DAYS)).sort(byDateDesc);\n'
        + '  log("赛道相关", onTopicAll.length, "条；近", DAYS, "天", recent.length, "条；可放宽到", MAX_DAYS, "天兜底", wider.length, "条");',
      ],
      [
        '  for (const x of filtered.sort((a, b) => String(b.date).localeCompare(String(a.date)))) {',
        '  for (const x of [...recent, ...wider]) {',
      ],
      [
        '  log("去重后待发布", fresh.length, "条");',
        '  log("去重后待发布", fresh.length, "条（其中近 " + DAYS + " 天新料 " + fresh.filter((x) => withinDays(x.date, DAYS)).length + " 条）");',
      ],
    ],
  },
  {
    file: "src/shell-auth.js",
    edits: [
      [
        '  function isToday(iso) {',
        '  /** 任务发布到大厅的时间：今天/昨天显示到分钟，更早显示日期——让「每天新增」一眼可见 */\n'
        + '  function pubLabel(iso) {\n'
        + '    const t = Date.parse(iso || "");\n'
        + '    if (!Number.isFinite(t)) return "";\n'
        + '    const d = new Date(t), now = new Date();\n'
        + '    const dayStart = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();\n'
        + '    const diff = Math.round((dayStart(now) - dayStart(d)) / 86400000);\n'
        + '    const hm = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");\n'
        + '    if (diff === 0) return `今天 ${hm} 发布`;\n'
        + '    if (diff === 1) return `昨天 ${hm} 发布`;\n'
        + '    return `${d.getMonth() + 1}月${d.getDate()}日 发布`;\n'
        + '  }\n'
        + '  function isToday(iso) {',
      ],
      [
        '        <span class="tk-meta">${esc(t.sourceName || "未标注信源")} · ${esc(t.date || "")}</span>\n'
        + '        ${t.reward ?',
        '        <span class="tk-meta">${esc(t.sourceName || "未标注信源")} · ${esc(t.date || "")}</span>\n'
        + '        ${pubLabel(t.createdAt) ? `<span class="tk-meta">${esc(pubLabel(t.createdAt))}</span>` : ""}\n'
        + '        ${t.reward ?',
      ],
      [
        '    $("tkCount").textContent = `${state.tasks.length} 个任务`;',
        '    const todayNew = state.tasks.filter((t) => isToday(t.createdAt)).length;\n'
        + '    $("tkCount").textContent = `${state.tasks.length} 个任务${todayNew ? ` · 今天新增 ${todayNew} 个` : ""}`;',
      ],
    ],
  },
];

let failed = 0;
const staged = [];
for (const { file, edits } of PATCHES) {
  const path = join(ROOT, file);
  let src = readFileSync(path, "utf8");
  const before = src;
  for (const [oldStr, newStr] of edits) {
    const n = src.split(oldStr).length - 1;
    if (n !== 1) {
      console.error(`✗ ${file}: 锚点出现 ${n} 次（应为 1）\n  ${oldStr.slice(0, 100).replace(/\n/g, "\\n")}`);
      failed++;
      continue;
    }
    src = src.replace(oldStr, newStr);
  }
  if (src !== before) staged.push({ path, file, src });
}

if (failed) {
  console.error(`\n共 ${failed} 处锚点对不上，未写任何文件。`);
  process.exit(1);
}
if (CHECK) {
  console.log(`✓ 全部锚点校验通过（${staged.length} 个文件待改）。--check 模式未写盘。`);
  process.exit(0);
}
for (const s of staged) {
  writeFileSync(s.path, s.src, "utf8");
  console.log(`✓ 已写入 ${s.file}`);
}
console.log("补丁完成。");
