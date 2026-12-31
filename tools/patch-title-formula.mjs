// 标题公式落地（幂等，可重复跑）：
// 1) 提示词改用中文弯引号 “”（避免模型为躲 JSON 转义而丢引号）；旧「最高优先级」三行规则与范例对齐新公式
// 2) 插入代码级标题体检/修补（tools/title-formula.snippet.js），并把硬伤接入 RSI 差距
// 3) 样例单测，结果写 tools/title-formula.test.txt（避免 Windows 控制台中文乱码）
import { readFileSync, writeFileSync } from "node:fs";
const P = "D:/program/raibbit/src/shell.js";
const SNIP = "D:/program/raibbit/tools/title-formula.snippet.js";
const OUT = "D:/program/raibbit/tools/title-formula.test.txt";
let s = readFileSync(P, "utf8");
const eol = s.includes("\r\n") ? "\r\n" : "\n";
const L = (x) => x.split(/\r?\n/).join(eol);
const log = [];
let changed = 0;
function rep(label, from, to) {
  from = L(from); to = L(to);
  const c = s.split(from).length - 1;
  if (c === 0 && s.includes(to)) { log.push("skip " + label + " (already applied)"); return; }
  if (c !== 1) throw new Error(label + ": expected 1 match, got " + c);
  s = s.replace(from, () => to); changed++; log.push("ok   " + label);
}

rep("R1-quote-rule", '必须含且仅含 1 组中文引号 "…"，引号内是核心爆点（≤7 字）。',
  '必须含且仅含 1 组中文弯引号 “…”（用全角 “ ”，不要用英文双引号，JSON 里不用转义），引号内是核心爆点（≤7 字）。');
rep("R2-emotion", '（打假/辟谣/夸张转述类必用；纯科研进展可省），接引号热词，形如「震惊，靠卖"复活猛犸象"」。',
  '（打假/辟谣/夸张转述类必用；爆料原文自带情绪词时必须保留；纯科研进展可省），接引号热词，形如「震惊，靠卖“复活猛犸象”」。');
rep("R3-question", '并以"？"收尾。', '并以「？」收尾。');
rep("R4-example1", '- 「震惊，靠卖"复活猛犸象" / 美国Colossal公司 / 新培育两只恐狼幼崽？」', '- 「震惊，靠卖“复活猛犸象” / 美国Colossal公司 / 新培育两只恐狼幼崽？」');
rep("R5-example2", '- 「炸裂，鸽子被夺舍成 / "活体无人机"了？ / 俄罗斯Neiry公司装的」', '- 「炸裂，鸽子被夺舍成 / “活体无人机”了？ / 俄罗斯Neiry公司装的」');
rep("R6-example3", '- 「脑机接口"可以轻松减重"？ / 康奈尔大学的实验 / 是AI突破还是减肥营销？」', '- 「脑机接口“可以轻松减重”？ / 康奈尔大学的实验 / 是AI突破还是减肥营销？」');
rep("R7-selfcheck", '含引号热词、含具名机构、末行带"？"；不满足就重写。', '含 1 组 “” 引号热词、含具名机构、末行带「？」；不满足就重写。');
rep("R8a-old-rule", '第 1 行钩子（≤14字，让人停下）/ 第 2 行信源或事件（≤14字）/ 第 3 行二元设问（≤14字）。',
  '第 1 行钩子（≤14字，含 1 组 “” 引号热词，让人停下）/ 第 2 行具名机构或事件（≤14字）/ 第 3 行二元设问（≤14字，以「？」收尾）。');
rep("R8b-old-example", '范例：「震惊，染发就接通脑机？ / Science 上的这篇研究报告 / 是科研还是浮夸？」',
  '范例：「震惊，靠卖“复活猛犸象” / 美国Colossal公司 / 新培育两只恐狼幼崽？」');

const snippet = readFileSync(SNIP, "utf8").replace(/\s+$/, "");
const anchor = "  /** 构建 RSI 自检反馈（对标差距 + 合规命中 + 质检提示） */";
if (s.includes("function titleIssues(")) log.push("skip R9-snippet (already applied)");
else {
  for (const id of ["TITLE_EMO", "TITLE_PANIC", "titleLen", "titleSegs", "titleIssues", "fixTitle", "plEnforceTitles", "plTitleGap"]) {
    if (new RegExp("\\b(const|let|var|function)\\s+" + id + "\\b").test(s)) throw new Error("name clash: " + id);
  }
  rep("R9-snippet", anchor, snippet + "\n\n" + anchor);
}
rep("R10-pipeline",
`        applyModelResult(obj);
        scan = runScan();
        // 2) 对标：拿差距（每轮都对标）
        rsiResult = await plRsiCompare();
        const gaps = (rsiResult.gaps || []).slice(0, 8);`,
`        plEnforceTitles(obj, item); // 标题公式：能确定性修的先修（引号热词 / 情绪词）
        applyModelResult(obj);
        scan = runScan();
        // 2) 对标：拿差距（每轮都对标）；标题公式的硬伤也算一条差距，驱动 RSI 重写
        rsiResult = await plRsiCompare();
        const gaps = [...plTitleGap(), ...(rsiResult.gaps || [])].slice(0, 8);`);

if (changed) writeFileSync(P, s, "utf8");
log.push("changed=" + changed + " eol=" + JSON.stringify(eol));

// 单测：样例标题跑修补 + 体检
const api = new Function("store", "pickedTitle", snippet + "\nreturn { titleIssues, fixTitle };")({ tone: "hook", deliv: {} }, () => "");
const cases = [
  ["脑机接口能轻松减重？ / 康奈尔大学24人实验 / 是突破还是实验室演示？", true],
  ["狒狒学习时会感到快乐？ / NeuroNews最新报道 / 这项发现到哪一步了", false],
  ["AI智能手环能测血糖？ / 苹果公司新专利 / 是真的还是噱头？", false],
  ["这可能是新疗法？ / 麻省总医院 / 离普通人还有多远？", false],
  ["美国心脏协会称步行能延寿？ / 1.2万人随访 / 是真的吗？", false],
  ["震惊，吃这个会致癌？ / 某某大学研究 / 是真是假？", true],
  ["脑机接口会致命？ / 某某大学研究 / 是真是假？", true],
  ["染发就能采集脑电", true],
  ["震惊，靠卖“复活猛犸象” / 美国Colossal公司 / 新培育两只恐狼幼崽？", true]
];
for (const [t, emo] of cases) {
  const out = api.fixTitle(t, emo);
  const r = api.titleIssues(out);
  log.push("IN  " + t + "  (emo=" + emo + ")");
  log.push("OUT " + out + "  hard=[" + r.hard.join("；") + "] soft=[" + r.soft.join("；") + "]");
}
writeFileSync(OUT, log.join("\n") + "\n", "utf8");
console.log("done changed=" + changed + " -> " + OUT);
