/**
 * 补丁（2026-12-22 用户要求）：任务支持选择「脑机接口 / 生命科学」方向；脑机接口爆料扩充约 10 倍。
 *  1) tools/radar-daily.mjs：BCI 源扩充到 7 个 + 每源 count=50；识别方向 topic(bci/life)；
 *     每天两个方向各留额度（BCI 至少 6 条），避免 BCI 被生命科学淹没。
 *  2) server/store/tasks.mjs：任务记录加 topic 字段，view() 对外下发。
 *  3) src/shell-auth.js：筛选加 topic；卡片加方向标签；搜索包含方向。
 *  4) src/shell.html：筛选面板加「方向」chips。
 * 每处替换断言只出现一次；对不上就整体不写盘。
 * 用法：node tools/patch-topic.mjs [--check]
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
        '  { id: "neuro", name: "Neuroscience News", url: "https://neurosciencenews.com/feed/" },\n'
        + '  { id: "sd_brain", name: "ScienceDaily 脑科学", url: "https://www.sciencedaily.com/rss/mind_brain/neuroscience.xml" },\n'
        + '  { id: "sd_bio", name: "ScienceDaily 生物前沿", url: "https://www.sciencedaily.com/rss/health_medicine/biotechnology.xml" },\n',
        '  { id: "neuro", name: "Neuroscience News", url: "https://neurosciencenews.com/feed/" },                       // BCI 主力\n'
        + '  { id: "sd_brain", name: "ScienceDaily 脑科学", url: "https://www.sciencedaily.com/rss/mind_brain/neuroscience.xml" }, // BCI 主力\n'
        + '  { id: "sd_mind", name: "ScienceDaily 心理健康", url: "https://www.sciencedaily.com/rss/mind_brain/mental_health.xml" }, // BCI 扩充\n'
        + '  { id: "natbrain", name: "Nature 脑科学", url: "https://www.nature.com/subjects/brain/news-and-commentary.rss" },     // BCI 扩充\n'
        + '  { id: "natneuro", name: "Nature 神经科学", url: "https://www.nature.com/subjects/neuroscience/news-and-commentary.rss" }, // BCI 扩充\n'
        + '  { id: "ieee_bio", name: "IEEE 生物医学", url: "https://spectrum.ieee.org/feeds/topic/biomedical.rss" },             // BCI 扩充\n'
        + '  { id: "geneng", name: "GEN 基因工程", url: "https://www.genengnews.com/feed/" },                                   // 生命科学扩充\n'
        + '  { id: "sd_bio", name: "ScienceDaily 生物前沿", url: "https://www.sciencedaily.com/rss/health_medicine/biotechnology.xml" },\n',
      ],
      [
        '  const api = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(feed.url)}&count=20`;',
        '  const api = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(feed.url)}&count=50`;',
      ],
      [
        'function onTopic(text) {\n'
        + '  const s = String(text || "");\n'
        + '  if (HARD_NOISE.test(s)) return false;\n'
        + '  return BCI_REL.test(s) || BIO_REL.test(s);\n'
        + '}',
        'function onTopic(text) {\n'
        + '  const s = String(text || "");\n'
        + '  if (HARD_NOISE.test(s)) return false;\n'
        + '  return BCI_REL.test(s) || BIO_REL.test(s);\n'
        + '}\n'
        + '/** 方向：脑机接口(bci) 优先，生命科学(life) 兜底 */\n'
        + 'function topicOf(text) {\n'
        + '  const s = String(text || "");\n'
        + '  return BCI_REL.test(s) ? "bci" : (BIO_REL.test(s) ? "life" : "life");\n'
        + '}',
      ],
      [
        '  const onTopicAll = all.filter((x) => onTopic(x.title + " " + x.summary));\n'
        + '  const byDateDesc = (a, b) => String(b.date).localeCompare(String(a.date));\n'
        + '  const recent = onTopicAll.filter((x) => withinDays(x.date, DAYS)).sort(byDateDesc);\n'
        + '  const wider = onTopicAll.filter((x) => !withinDays(x.date, DAYS) && withinDays(x.date, MAX_DAYS)).sort(byDateDesc);\n'
        + '  log("赛道相关", onTopicAll.length, "条；近", DAYS, "天", recent.length, "条；可放宽到", MAX_DAYS, "天兜底", wider.length, "条");',
        '  const onTopicAll = all.filter((x) => onTopic(x.title + " " + x.summary))\n'
        + '    .map((x) => ({ ...x, topic: topicOf(x.title + " " + x.summary) }));\n'
        + '  const byDateDesc = (a, b) => String(b.date).localeCompare(String(a.date));\n'
        + '  const recent = onTopicAll.filter((x) => withinDays(x.date, DAYS)).sort(byDateDesc);\n'
        + '  const wider = onTopicAll.filter((x) => !withinDays(x.date, DAYS) && withinDays(x.date, MAX_DAYS)).sort(byDateDesc);\n'
        + '  const pool = [...recent, ...wider];\n'
        + '  log("赛道相关", onTopicAll.length, "条（脑机", onTopicAll.filter((x) => x.topic === "bci").length,\n'
        + '    "条 / 生命科学", onTopicAll.filter((x) => x.topic === "life").length, "条）；近", DAYS, "天", recent.length, "条；可放宽到", MAX_DAYS, "天兜底", wider.length, "条");',
      ],
      [
        '  for (const x of [...recent, ...wider]) {\n'
        + '    const id = tipIdOf(x), nu = normUrl(x.url);\n'
        + '    if (existingTipIds.has(id) || seenUrls.has(nu)) continue;\n'
        + '    if (seenTitles.some((t) => tooSimilar(t, x.title))) continue;\n'
        + '    fresh.push({ ...x, tipId: id });\n'
        + '    seenUrls.add(nu);\n'
        + '    seenTitles.push(x.title);\n'
        + '    if (fresh.length >= remain) break;\n'
        + '  }\n'
        + '  log("去重后待发布", fresh.length, "条（其中近 " + DAYS + " 天新料 " + fresh.filter((x) => withinDays(x.date, DAYS)).length + " 条）");',
        '  // 方向配额：脑机接口每天至少 BCI_MIN 条，先挑 BCI 再挑生命科学，保证 BCI 不被淹没\n'
        + '  const BCI_MIN = Math.min(Number(process.env.RADAR_BCI_MIN) || 6, remain);\n'
        + '  const ordered = [...pool.filter((x) => x.topic === "bci"), ...pool.filter((x) => x.topic === "life")];\n'
        + '  for (const x of ordered) {\n'
        + '    const id = tipIdOf(x), nu = normUrl(x.url);\n'
        + '    if (existingTipIds.has(id) || seenUrls.has(nu)) continue;\n'
        + '    if (seenTitles.some((t) => tooSimilar(t, x.title))) continue;\n'
        + '    fresh.push({ ...x, tipId: id });\n'
        + '    seenUrls.add(nu);\n'
        + '    seenTitles.push(x.title);\n'
        + '    if (fresh.length >= remain) break;\n'
        + '  }\n'
        + '  const bciCnt = fresh.filter((x) => x.topic === "bci").length;\n'
        + '  log("去重后待发布", fresh.length, "条（脑机", bciCnt, "条 / 生命科学", fresh.length - bciCnt,\n'
        + '    "条；近", DAYS, "天新料", fresh.filter((x) => withinDays(x.date, DAYS)).length, "条）");',
      ],
      [
        '    for (const angle of angles) {\n'
        + '      index.push({\n'
        + '        id: "t_" + createHash("sha1").update(tipId + angle.title + Math.random()).digest("hex").slice(0, 16),\n'
        + '        title, tipId, ...base,',
        '    for (const angle of angles) {\n'
        + '      index.push({\n'
        + '        id: "t_" + createHash("sha1").update(tipId + angle.title + Math.random()).digest("hex").slice(0, 16),\n'
        + '        title, tipId, topic: item.topic || "life", ...base,',
      ],
    ],
  },
  {
    file: "server/store/tasks.mjs",
    edits: [
      [
        '      id: t.id, title: t.title, tipId: t.tipId || "",',
        '      id: t.id, title: t.title, tipId: t.tipId || "", topic: t.topic || "life",',
      ],
      [
        '      tags: cleanTags(input.tags)\n',
        '      tags: cleanTags(input.tags),\n'
        + '      topic: input.topic === "bci" ? "bci" : "life"\n',
      ],
    ],
  },
  {
    file: "src/shell-auth.js",
    edits: [
      [
        '    filters: { q: "", tier: "", tags: [], source: "", sort: "new", when: "" },',
        '    filters: { q: "", tier: "", topic: "", tags: [], source: "", sort: "new", when: "" },',
      ],
      [
        '      if (f.when && !withinWhen(t.createdAt, f.when)) return false;',
        '      if (f.when && !withinWhen(t.createdAt, f.when)) return false;\n'
        + '      if (f.topic && (t.topic || "life") !== f.topic) return false;',
      ],
      [
        '        const hay = `${t.title} ${t.angleTitle} ${t.sourceName} ${(t.tags || []).join(" ")}`.toLowerCase();',
        '        const hay = `${t.title} ${t.angleTitle} ${t.sourceName} ${(t.tags || []).join(" ")} ${t.topic === "bci" ? "脑机接口 bci" : "生命科学"}`.toLowerCase();',
      ],
      [
        '        ${t.tier ? `<span class="badge pine">${esc(t.tier)} 级 · ${esc(t.score)}</span>` : ""}',
        '        ${t.topic === "bci" ? \'<span class="badge gold">脑机接口</span>\' : \'<span class="badge pine">生命科学</span>\'}\n'
        + '        ${t.tier ? `<span class="badge pine">${esc(t.tier)} 级 · ${esc(t.score)}</span>` : ""}',
      ],
      [
        '    document.querySelectorAll("#tkFltWhen [data-when]").forEach((x) => x.classList.toggle("is-on", x.dataset.when === state.filters.when));',
        '    document.querySelectorAll("#tkFltWhen [data-when]").forEach((x) => x.classList.toggle("is-on", x.dataset.when === state.filters.when));\n'
        + '    document.querySelectorAll("#tkFltTopic [data-topic]").forEach((x) => x.classList.toggle("is-on", x.dataset.topic === state.filters.topic));',
      ],
      [
        '    const when = $("tkFltWhen");',
        '    const topicBox = $("tkFltTopic");\n'
        + '    if (topicBox) topicBox.addEventListener("click", (e) => {\n'
        + '      const b = e.target.closest("[data-topic]");\n'
        + '      if (!b) return;\n'
        + '      state.filters.topic = b.dataset.topic;\n'
        + '      renderTasks();\n'
        + '    });\n'
        + '    const when = $("tkFltWhen");',
      ],
      [
        '      state.filters = { q: "", tier: "", tags: [], source: "", sort: "new", when: "" };',
        '      state.filters = { q: "", tier: "", topic: "", tags: [], source: "", sort: "new", when: "" };',
      ],
    ],
  },
  {
    file: "src/shell.html",
    edits: [[
      '        <div class="mk-flt">\n'
      + '          <div class="mk-flt-ttl">发布时间</div>',
      '        <div class="mk-flt">\n'
      + '          <div class="mk-flt-ttl">方向</div>\n'
      + '          <div class="mk-chips" id="tkFltTopic">\n'
      + '            <button type="button" class="mk-chip is-on" data-topic="">全部</button>\n'
      + '            <button type="button" class="mk-chip" data-topic="bci">脑机接口</button>\n'
      + '            <button type="button" class="mk-chip" data-topic="life">生命科学</button>\n'
      + '          </div>\n'
      + '        </div>\n'
      + '        <div class="mk-flt">\n'
      + '          <div class="mk-flt-ttl">发布时间</div>',
    ]],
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
      console.error(`✗ ${file}: 锚点出现 ${n} 次（应为 1）\n  ${oldStr.slice(0, 110).replace(/\n/g, "\\n")}`);
      failed++;
      continue;
    }
    src = src.replace(oldStr, newStr);
  }
  if (src !== before) staged.push({ path, file, src });
}
if (failed) { console.error(`\n共 ${failed} 处锚点对不上，未写任何文件。`); process.exit(1); }
if (CHECK) { console.log(`✓ 全部锚点校验通过（${staged.length} 个文件待改）。--check 模式未写盘。`); process.exit(0); }
for (const s of staged) { writeFileSync(s.path, s.src, "utf8"); console.log(`✓ 已写入 ${s.file}`); }
console.log("补丁完成。");
