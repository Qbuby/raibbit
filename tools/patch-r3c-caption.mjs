// 第 3 轮补丁 c（幂等）：说明不和标签说同一句话（「平均减重 | 14.9% | 平均减重」）；补两种来源：去掉标签后的时间窗口（「68 周后」）、前一分句剥掉数字
// 同时把 test-r3 里「desc 必须含 28.4」的旧断言换成新标准（接着大数字往下读、不重复数字）
import { readFileSync, writeFileSync } from "node:fs";

const log = [];
function load(file) {
  const raw = readFileSync(file, "utf8");
  const crlf = (raw.match(/\r\n/g) || []).length * 2 > (raw.match(/\n/g) || []).length;
  return { file, raw, crlf, s: raw.replace(/\r\n/g, "\n") };
}
function save(f) {
  const out = f.crlf ? f.s.replace(/\n/g, "\r\n") : f.s;
  if (out !== f.raw) writeFileSync(f.file, out, "utf8");
  log.push("written " + f.file.split("/").pop() + "=" + (out !== f.raw));
}
function rep(f, label, from, to) {
  const c = f.s.split(from).length - 1;
  if (c === 0) { log.push((f.s.includes(to) ? "skip " : "MISS ") + label); return; }
  if (c > 1) { log.push("AMBIG " + label + " x" + c); return; }
  f.s = f.s.replace(from, () => to);
  log.push("ok   " + label);
}

const NEW = String.raw`/** 数据卡说明：像参考片那样接着大数字往下读（「28.4万」+「名患者的眼底照片」），不重复本卡数字，也不和标签说同一句话。
 *  依次试：模型给的 desc（不是钩子、不带数字）→ 正文里数字后面的半句 → 同句下一分句 → 数字前面的半句
 *  → 去掉标签后的时间窗口（「68 周后」）→ 前半句剥掉数字 → 前一分句剥掉数字 → 模型 desc 剥掉本卡数字；都不行返回 ""，由 descFor 兜底 */
function captionFor(key, info, maxW, given, avoid) {
  try {
    const own = new Set([key]);
    const clean = (x) => String(x == null ? "" : x).replace(/\s+/g, " ").trim().replace(/^[，,、：:；;。\s]+|[，,、：:；;。\s]+$/g, "");
    const noNum = (x) => !numHits(x).length;
    const timeOnly = (x) => numHits(x).every((h) => /^-?\d+(?:\.\d+)?\s*(周|个月|年|天|小时|分钟)/.test(x.slice(h.index)));
    const av = clean(avoid);
    const same = (x) => !!av && (x === av || av.includes(x) || (x.includes(av) && vwOf(x) - vwOf(av) < 2));
    const ok = (x, min) => !!x && vwOf(x) >= min && !same(x);
    const unhedge = (x) => {
      let y = clean(x);
      for (let k = 0; k < 3; k++) y = y.replace(/(大约|超过|接近|只有|仅有|高达|约|达|为|是|仅|超|近|≈|~|的)\s*$/, "").trim();
      return y;
    };
    const lead = (x) => clean(x).replace(/^[后内里时]+/, "");
    let late = "";
    if (given && !isHooky(given, info)) {
      const g = clean(given);
      if (ok(g, 2) && vwOf(g) <= maxW + 4 && noNum(g)) return cutCaption(g, maxW);
      const g2 = clean(stripNums(g, own));
      if (ok(g2, 3) && noNum(g2)) late = g2;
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
        if (ok(after, 2) && noNum(after)) return cutCaption(after, maxW);
        const after2 = clean(stripNums(after, null));
        if (after && ok(after2, 3) && noNum(after2)) return cutCaption(after2, maxW);
        const next = clean(cls[i + 1]);
        if (ok(next, 3) && noNum(next) && !isHooky(next, info)) return cutCaption(next, maxW);
        const before = unhedge(cl.slice(0, h.index));
        if (ok(before, 3) && noNum(before)) return cutCaption(before, maxW);
        if (av && before.includes(av)) {
          const b3 = unhedge(before.replace(av, ""));
          if (vwOf(b3) >= 2 && timeOnly(b3)) return cutCaption(b3, maxW);
        }
        const before2 = lead(unhedge(stripNums(before, null)));
        if (ok(before2, 3) && noNum(before2)) return cutCaption(before2, maxW);
        const prev = lead(unhedge(stripNums(cls[i - 1] || "", null)));
        if (ok(prev, 3) && noNum(prev) && !isHooky(prev, info)) return cutCaption(prev, maxW);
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
function captionOr(key, info, maxW, avoid) {
  return captionFor(key, info, maxW, "", avoid) || descFor(key, info, maxW);
}
`;

const A = load("D:/program/raibbit/src/shell-anim.js");
if (A.s.includes("function captionFor(key, info, maxW, given, avoid)")) log.push("skip block");
else {
  const START = "  /** 数据卡说明：像参考片那样接着大数字往下读";
  const a = A.s.indexOf(START);
  const b = a < 0 ? -1 : A.s.indexOf("  function captionOr(", a);
  const e = b < 0 ? -1 : A.s.indexOf("\n  }\n", b);
  if (a < 0 || b < 0 || e < 0) throw new Error("block markers not found " + [a, b, e].join(","));
  A.s = A.s.slice(0, a) + NEW.split("\n").map((l) => (l ? "  " + l : l)).join("\n") + A.s.slice(e + 5);
  log.push("ok   replace captionFor/captionOr");
}
rep(A, "fixCards-avoid", "const found = captionFor(sv.hit.key, info, 14, desc) || descFor(sv.hit.key, info, 14);", "const found = captionFor(sv.hit.key, info, 14, desc, label) || descFor(sv.hit.key, info, 14);");
rep(A, "bodyCards-avoid", "value: h.disp, desc: captionOr(h.key, info, 14), key: h.key", "value: h.disp, desc: captionOr(h.key, info, 14, labelBefore(s, h.index) || \"关键数据\"), key: h.key");
save(A);

const T = load("D:/program/raibbit/tools/test-r3.mjs");
const OLD_T = "check(\"第 1 张 desc 是含 28.4 的正文分句（不是钩子问句）\"";
const NEW_T = String.raw`check("第 1 张 desc 接着大数字往下读（不重复 28.4、不是问句、取自正文）", !!r2[0] && !!r2[0][2] && !/28\.4/.test(r2[0][2]) && !/[？?]/.test(r2[0][2]) && ORIGINAL.replace(/\s/g, "").includes(r2[0][2].replace(/[…\s]/g, "")), r2[0] && r2[0][2]);`;
const lines = T.s.split("\n");
const li = lines.findIndex((l) => l.includes(OLD_T));
if (li >= 0) { lines[li] = NEW_T; T.s = lines.join("\n"); log.push("ok   test-r3 desc assertion @" + (li + 1)); }
else log.push(T.s.includes("第 1 张 desc 接着大数字往下读") ? "skip test assertion" : "MISS test assertion");
save(T);
console.log(log.join("\n"));
