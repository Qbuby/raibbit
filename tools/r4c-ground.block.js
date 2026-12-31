  /* ---- 第 4 轮补丁 c：标题 + 数据卡校验（文案阶段；插在「跨页数字去重 end」标记之前，现有测试按标记截取会一并截到）----
   * 数字：标题和数据卡里的数字必须能在原文里找到。中文数字先折算成阿拉伯数字（原文、卡片两边都折算）；取数和万 / 亿折算沿用 plNumHits，
   *       比对只看数值、不看单位（35000美元 / 3.5万美元 / $35,000 算同一个数）；个位数和分数（2/3、三分之二）不查；年份沿用 plNumHits 的排除。
   * 跑题：不用分词（本机分词会把「康奈尔」拆成单字）。去掉标点 / 空白 / 数字 / 拉丁字母后，取标题全部相邻两字组合，看落在原文里的比例，
   *       低于 PL_TOPIC_MIN 判跑题。宁可漏判，不要误判（误判会让正常标题被退回原标题）。
   * 兜底：只在最后一轮仍不过时用（plGroundFallback）：选中的标题换成原标题；查不到数字的那一页 card 置空（applyModelResult 接受空卡）。标题和数据卡各管各的。 */
  const PL_TOPIC_MIN = 0.12;    // 二字组合重合率下限（校准数据见 tools/patch-r4c.report.md）
  const PL_TOPIC_MIN_BG = 8;    // 标题的二字组合少于这个数不判
  const PL_TOPIC_MIN_SRC = 30;  // 原文汉字少于这个数不判（外文 / 太短的原文没有统计意义）
  const PL_CN_UNIT = /^(?:%|％|个百分点|倍|岁|个月|个|年|周|天|小时|分钟|人|例|名|只|项|次|美元|元|度|公里|千米|米)/;
  const plCnD = (ch) => (ch === "〇" ? 0 : ch === "两" ? 2 : "零一二三四五六七八九".indexOf(ch));   // 数字位：0-9，不是数字位返回 -1
  const plCnM = (ch) => [10, 100, 1000]["十百千".indexOf(ch)] || 0;                                  // 十 / 百 / 千，其它返回 0
  /** 一段中文整数 → 数；写法不规范（三五 / 万一 / 千万 / 单独的百）返回 null，调用方原样保留：宁可不折算也不乱折算 */
  function plCnInt(s) {
    if (s.length === 1 && plCnD(s) >= 0) return plCnD(s);
    let yi = 0, wan = 0, sec = 0, d = -1, last = 0, zero = false, sawWan = false, sawYi = false;
    for (const ch of s) {
      const dv = plCnD(ch), mv = plCnM(ch);
      if (dv === 0) { if (d >= 0) return null; zero = true; continue; }
      if (dv > 0) { if (d >= 0) return null; d = dv; continue; }
      if (mv) {
        if (d < 0) { if (ch !== "十") return null; d = 1; }
        sec += d * mv; last = mv; d = -1;
        continue;
      }
      if (ch === "万") {
        if (sawWan) return null;
        if (d >= 0) { sec += d; d = -1; }
        if (!sec) return null;
        wan = sec * 1e4; sec = 0; last = 1e4; sawWan = true;
        continue;
      }
      if (ch === "亿") {
        if (sawYi) return null;
        if (d >= 0) { sec += d; d = -1; }
        if (!(wan + sec)) return null;
        yi = (wan + sec) * 1e8; wan = 0; sec = 0; last = 1e8; sawWan = false; sawYi = true;
        continue;
      }
      return null;
    }
    if (d >= 0) sec += (!zero && last > 10) ? d * last / 10 : d;   // 口语省略末位：一百二 = 120，三千五 = 3500，一万二 = 12000
    const v = yi + wan + sec;
    return v > 0 ? v : null;
  }
  /** 中文数（可带「点」小数）→ 阿拉伯数字串；折不了返回 null；本来就是数字的原样返回 */
  function plCnVal(r) {
    if (/^\d+(?:\.\d+)?$/.test(r)) return r;
    const m = /^([零〇一二两三四五六七八九十百千万亿]+)(?:点([零〇一二三四五六七八九]+))?$/.exec(r);
    if (!m) return null;
    const n = plCnInt(m[1]);
    if (n == null) return null;
    return m[2] ? n + "." + m[2].split("").map((c) => plCnD(c)).join("") : String(n);
  }
  /** 比对前的归一（只给比对用，不改显示文字）：全角数字 / 千分位逗号 / 英文 million 等 / 百分之X → X% / X分之Y → Y/X / 中文数字 → 阿拉伯数字 */
  function plCnNorm(text) {
    let s = String(text == null ? "" : text);
    s = s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
    s = s.replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
    s = s.replace(/(\d+(?:\.\d+)?)\s*(trillion|billion|million|thousand)\b/gi,
      (m, n, w) => String(Number((Number(n) * ({ trillion: 1e12, billion: 1e9, million: 1e6, thousand: 1e3 })[w.toLowerCase()]).toPrecision(12))));
    s = s.replace(/百分之\s*(\d+(?:\.\d+)?|[零〇一二两三四五六七八九十百千万亿]+(?:点[零〇一二三四五六七八九]+)?)/g,
      (m, n) => { const v = plCnVal(n); return v == null ? m : v + "%"; });
    s = s.replace(/([零〇一二两三四五六七八九十百千万亿]+|\d+)分之([零〇一二两三四五六七八九十百千万亿]+(?:点[零〇一二三四五六七八九]+)?|\d+(?:\.\d+)?)/g,
      (m, a, b) => { const x = plCnVal(a); const y = plCnVal(b); return x == null || y == null ? m : y + "/" + x; });
    return s.replace(/[零〇一二两三四五六七八九十百千万亿]+(?:点[零〇一二三四五六七八九]+)?/g, (m, off, whole) => {
      if (/[几数]/.test(whole.charAt(off - 1)) || whole.charAt(off + m.length) === "几") return m;   // 几十万 / 数十万 / 十几个：不是确数
      if (m === "十" && !PL_CN_UNIT.test(whole.slice(off + 1))) return m;                              // 十分 / 十足 / 十大 这类词不折算
      const v = plCnVal(m);
      return v == null ? m : v;
    });
  }
  /** 原文条目的全部文字字段（原标题 / 摘要 / 信源 / 日期 / 链接 / 角度 / 一句话反差 / 点评…）拼成一串 */
  function plSrcText(item) {
    if (!item || typeof item !== "object") return "";
    return Object.keys(item).map((k) => (typeof item[k] === "string" ? item[k] : "")).filter(Boolean).join("\n");
  }
  function plNumVal(h) { return String(Math.abs(Number(String(h.key).split("|")[0]))); }
  /** 原文里出现过的数值集合（原文这边不跳过任何数：个位数、分数里的数都算有） */
  function plSrcNums(src) {
    const set = new Set();
    for (const h of plNumHits(plCnNorm(src))) set.add(plNumVal(h));
    return set;
  }
  /** 一段文字里原文查不到的数（显示串，去重）。个位数不查；分数（2/3、三分之二）不查；只比数值不比单位 */
  function plUngrounded(text, known) {
    const s = plCnNorm(text).replace(/\d+(?:\.\d+)?(?:\s*[/／]\s*\d+(?:\.\d+)?)+/g, " ");
    const out = [];
    for (const h of plNumHits(s)) {
      const v = plNumVal(h);
      if (/^\d$/.test(v) || known.has(v) || out.includes(h.disp)) continue;
      out.push(h.disp);
    }
    return out;
  }
  /** 去掉标点 / 空白 / 数字 / 拉丁字母后，在连续汉字串里取全部相邻两字组合（不分词；拉丁词当分隔，不造「国公」这种跨词拼接） */
  function plBigrams(s) {
    const out = [];
    for (const run of String(s == null ? "" : s).split(/[^\u4e00-\u9fff]+/)) {
      for (let i = 0; i + 1 < run.length; i++) out.push(run.slice(i, i + 2));
    }
    return out;
  }
  const PL_TOPIC_SKIP = new Set(["震惊", "炸裂", "炸锅", "离谱", "还是", "到底"]);   // 提示词规定每条标题都要有的情绪词 / 「是A还是B」骨架：不带选题信息，不计入重合率
  /** 标题和原文的二字组合重合率（标题里的情绪词 / 「还是」骨架不计）；标题太短 / 原文汉字太少不判（ok = true，rate = null） */
  function plTitleTopic(title, src) {
    const bg = plBigrams(title).filter((b) => !PL_TOPIC_SKIP.has(b));
    const cjk = (String(src || "").match(/[\u4e00-\u9fff]/g) || []).length;
    if (bg.length < PL_TOPIC_MIN_BG || cjk < PL_TOPIC_MIN_SRC) return { ok: true, rate: null, n: bg.length };
    const base = new Set(plBigrams(src));
    const rate = bg.filter((b) => base.has(b)).length / bg.length;
    return { ok: rate >= PL_TOPIC_MIN, rate, n: bg.length };
  }
  /** 模型原始结果里选定的那条标题 { k, i, text }；titlePick 缺失 / 对不上 → null（成片会直接用原标题，没有可校验的） */
  function plPickedOf(o) {
    if (!o || typeof o !== "object" || !o.titles || typeof o.titles !== "object" || typeof o.titlePick !== "string") return null;
    const [k, ix] = o.titlePick.split("|");
    const i = Number(ix);
    if (!Number.isInteger(i) || i < 0) return null;
    const v = o.titles[k];
    const text = Array.isArray(v) ? v[i] : (i === 0 ? v : null);
    return text != null && String(text).trim() ? { k, i, text: String(text) } : null;
  }
  /** 校验模型原始结果（apply 之前）：返回 { gaps, titleOff, titleNums, titleRate, cards:[{ i, nums }] }；gaps 并入 RSI 的对标差距。自己出错就当没发现问题，绝不抛 */
  function plGroundCheck(obj, item) {
    const g = { gaps: [], titleOff: false, titleNums: [], titleRate: null, cards: [] };
    try {
      const src = plSrcText(item);
      if (!src.trim() || !obj || typeof obj !== "object") return g;
      const known = plSrcNums(src);
      const pk = plPickedOf(obj);
      if (pk) {
        const tp = plTitleTopic(pk.text, src);
        g.titleRate = tp.rate;
        g.titleOff = !tp.ok;
        g.titleNums = plUngrounded(pk.text, known);
        if (g.titleOff) g.gaps.push("标题跑题：「" + pk.text + "」与原文的二字词重合率仅 " + Math.round(tp.rate * 100) + "%（低于 " + Math.round(PL_TOPIC_MIN * 100) + "%）→ 标题里的机构、事件、数字必须出自本条原文；范例里的康奈尔、活电脑、恐狼幼崽等只是格式示范，不得搬用，按本条原文重写");
        if (g.titleNums.length) g.gaps.push("标题数字：「" + g.titleNums.join("、") + "」在原文里找不到 → 标题里的数字只能用原文里真有的；原文没有就改成定性说法，不要编");
      }
      (Array.isArray(obj.ps) ? obj.ps.slice(0, 4) : []).forEach((p, i) => {
        const bad = [];
        for (const t of plCardTexts(p && p.card)) for (const d of plUngrounded(t, known)) if (!bad.includes(d)) bad.push(d);
        if (bad.length) g.cards.push({ i, nums: bad });
      });
      if (g.cards.length) g.gaps.push("数据卡数字：" + g.cards.map((c) => "P" + (c.i + 1) + "「" + c.nums.slice(0, 3).join("、") + "」").join("；") + " 在原文里找不到 → card 里的数字只能来自原文；没有就删掉这一项或换成原文里真有的数字，不要编");
    } catch (e) { /* 校验自己出错不能拖垮出片：当没发现问题 */ }
    return g;
  }
  /** 兜底（只在最后一轮仍不过时调，apply 之前改模型原始结果，DOM 与 store 自然一致）：标题不过 → 选中的标题换成原标题；
   *  数据卡里查不到数字的页 → card 置空（动画退回从正文抽取）。标题和数据卡各管各的。返回做了什么；不抛 */
  function plGroundFallback(obj, item, g) {
    const r = { title: false, cards: [] };
    try {
      if (!obj || typeof obj !== "object" || !g) return r;
      const orig = String((item && (item.titleZh || item.titleEn)) || "").trim();
      const pk = orig && (g.titleOff || (g.titleNums && g.titleNums.length)) ? plPickedOf(obj) : null;
      if (pk) {
        if (Array.isArray(obj.titles[pk.k])) obj.titles[pk.k][pk.i] = orig; else obj.titles[pk.k] = orig;
        r.title = true;
      }
      (g.cards || []).forEach((c) => {
        if (Array.isArray(obj.ps) && obj.ps[c.i] && typeof obj.ps[c.i] === "object") { obj.ps[c.i].card = null; r.cards.push(c.i); }
      });
    } catch (e) { /* 兜底本身出错：保持现状，不中断出片 */ }
    return r;
  }
  /** 状态栏里追加的兜底提示；没兜底返回空串 */
  function plGroundNote(fb) {
    const cs = (fb && fb.cards) || [];
    if (!fb || (!fb.title && !cs.length)) return "";
    return " · 兜底：" + [fb.title ? "标题退回原标题" : "", cs.length ? cs.map((i) => "P" + (i + 1)).join("、") + " 数据卡置空" : ""].filter(Boolean).join("，");
  }
