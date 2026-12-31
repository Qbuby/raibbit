// 第 3 轮补丁 b（幂等，可重复跑）：数据卡说明改成「接着大数字往下读」的半句；label 已有就不再拼剥下来的词
// 起因：上轮回放 P2 成了「眼底照片患者 | 28.4万 | 用约 28.4 万名患者的眼底照…」：标签别扭、说明里数字重复、句尾被截断
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "D:/program/raibbit/src/shell-anim.js";
const raw = readFileSync(FILE, "utf8");
const crlf = (raw.match(/\r\n/g) || []).length * 2 > (raw.match(/\n/g) || []).length;
let s = raw.replace(/\r\n/g, "\n");
const log = [];

const BLOCK = String.raw`/** 说明栏截短：超宽时优先断在动词/连词前（「名患者的眼底照片 | 训练…」），再去掉尾巴上的「的」、连词和时间副词；断不开才硬截加「…」，且不切半个拉丁词 */
function cutCaption(text, maxW) {
  const t = String(text == null ? "" : text).replace(/\s+/g, " ").trim().replace(/^[，,、：:；;。\s]+|[，,、：:；;。\s]+$/g, "");
  if (!t || vwOf(t) <= maxW) return t;
  const tail = (x) => x.replace(/(每周|每天|每日|每月|每年|同时|都|也|还|均|再|又)$/, "").replace(/[的地得之与和及、，,\s]+$/, "");
  const re = /训练|用于|用来|进行|通过|发现|显示|表明|预测|比较|相比|导致|帮助|使得|提示|意味|证明|需要|可以|能够|已经|正在|仍需|还需|注射|服用|接受|参与|参加|使用|采用|治疗|干预|并|但|而/g;
  let best = "";
  let m;
  while ((m = re.exec(t))) {
    const head = tail(t.slice(0, m.index));
    if (vwOf(head) >= 3 && vwOf(head) <= maxW) best = head;
  }
  if (best) return best;
  let out = "";
  for (const ch of t) {
    if (vwOf(out + ch) > maxW - 1) break;
    out += ch;
  }
  if (/[A-Za-z0-9]$/.test(out) && /^[A-Za-z0-9]/.test(t.slice(out.length))) out = out.replace(/[A-Za-z0-9]+$/, "");
  out = out.trim();
  return out ? out + "…" : "";
}
/** 数据卡说明：像参考片那样接着大数字往下读（「28.4万」+「名患者的眼底照片」），不重复本卡数字。
 *  依次试：模型给的 desc（不是钩子、不带数字）→ 正文里数字后面的半句 → 同句下一分句 → 数字前面的半句 → 模型 desc 剥掉本卡数字；
 *  都不行返回 ""，由原来的 descFor 兜底 */
function captionFor(key, info, maxW, given) {
  try {
    const own = new Set([key]);
    const clean = (x) => String(x == null ? "" : x).replace(/\s+/g, " ").trim().replace(/^[，,、：:；;。\s]+|[，,、：:；;。\s]+$/g, "");
    const noNum = (x) => !numHits(x).length;
    const unhedge = (x) => {
      let y = clean(x);
      for (let k = 0; k < 3; k++) y = y.replace(/(大约|超过|接近|只有|仅有|高达|约|达|为|是|仅|超|近|≈|~|的)\s*$/, "").trim();
      return y;
    };
    let late = "";
    if (given && !isHooky(given, info)) {
      const g = clean(given);
      if (vwOf(g) >= 2 && vwOf(g) <= maxW + 4 && noNum(g)) return cutCaption(g, maxW);
      const g2 = clean(stripNums(g, own));
      if (vwOf(g2) >= 3 && noNum(g2)) late = g2;
    }
    const body = String((info && info.body) || "") + "。" + (info && Array.isArray(info.sentences) ? info.sentences.join("。") : "");
    scan: for (const sen of body.split(/[。！？!?；;\n]+/)) {
      if (!sen.trim()) continue;
      const cls = sen.split(/[，,：:]/);
      for (let i = 0; i < cls.length; i++) {
        const cl = cls[i];
        const h = numHits(cl).find((x) => x.key === key);
        if (!h) continue;
        const re = new RegExp(NUM_RE.source, "g");
        re.lastIndex = Math.max(0, h.index);
        const m = re.exec(cl);
        const end = m ? m.index + m[0].length : h.index;
        const after = clean(cl.slice(end));
        if (vwOf(after) >= 2 && noNum(after)) return cutCaption(after, maxW);
        const after2 = clean(stripNums(after, null));
        if (after && vwOf(after2) >= 3 && noNum(after2)) return cutCaption(after2, maxW);
        const next = clean(cls[i + 1]);
        if (vwOf(next) >= 3 && noNum(next) && !isHooky(next, info)) return cutCaption(next, maxW);
        const before = unhedge(cl.slice(0, h.index));
        if (vwOf(before) >= 3 && noNum(before)) return cutCaption(before, maxW);
        const before2 = unhedge(stripNums(before, null)).replace(/^[后内里时]+/, "");
        if (vwOf(before2) >= 3 && noNum(before2)) return cutCaption(before2, maxW);
        break scan;
      }
    }
    return late ? cutCaption(late, maxW) : "";
  } catch (e) {
    console.warn("[raibbit-anim] 数据卡说明生成失败，交给 descFor", e);
    return "";
  }
}
/** 正文补卡、去重搬卡也走新说明；新说明给不出来再用原来的「含数字的最短分句」 */
function captionOr(key, info, maxW) {
  return captionFor(key, info, maxW, "") || descFor(key, info, maxW);
}
`;

function rep(label, from, to) {
  const c = s.split(from).length - 1;
  if (c === 0) { log.push((s.includes(to) ? "skip " : "MISS ") + label); return; }
  if (c > 1) { log.push("AMBIG " + label + " x" + c); return; }
  s = s.replace(from, () => to);
  log.push("ok   " + label);
}

if (s.includes("function captionFor(")) log.push("skip insert");
else {
  const ANCHOR = "/** 彩色数据卡（每行 label|value|desc）统一整理";
  const at = s.indexOf(ANCHOR);
  if (at < 0 || s.indexOf(ANCHOR, at + 1) >= 0) throw new Error("anchor missing or not unique");
  const ls = s.lastIndexOf("\n", at) + 1;
  const indent = s.slice(ls, at);
  if (indent.trim()) throw new Error("anchor not at line start");
  s = s.slice(0, ls) + BLOCK.split("\n").map((l) => (l ? indent + l : l)).join("\n") + s.slice(ls);
  log.push("ok   insert cutCaption/captionFor/captionOr indent=" + indent.length);
}
rep("fixCards-desc", "const found = descFor(sv.hit.key, info, 14);", "const found = captionFor(sv.hit.key, info, 14, desc) || descFor(sv.hit.key, info, 14);");
rep("fixCards-label", "else if (!label.includes(sv.rest) && vwOf(label + glue + sv.rest) <= 7) label = label + glue + sv.rest;", "/* label 已有就不再拼剥下来的词（「眼底照片患者」读着别扭），这层意思交给 desc */");
const src0 = s;
let n = 0;
s = s.replace(/(^|[^\w.$])descFor\(/g, (m0, pre, off) => {
  const before = src0.slice(Math.max(0, off - 16), off + pre.length);
  if (/function\s*$/.test(before) || /\|\|\s*$/.test(before)) return m0;
  n++;
  return pre + "captionOr(";
});
log.push("ok   other descFor calls -> captionOr: " + n);
const out = crlf ? s.replace(/\n/g, "\r\n") : s;
if (out !== raw) writeFileSync(FILE, out, "utf8");
console.log(log.join("\n") + "\nwritten=" + (out !== raw) + " crlf=" + crlf);
