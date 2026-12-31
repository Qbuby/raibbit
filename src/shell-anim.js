/* =========================================================================
   代码动画（raea）
   - 选模板 → 按本幕文案预填参数 → 服务端用 raea 渲染成 MP4 入素材库 → 挂到本幕
   - 按轮播视窗的宽高比出片（宽固定 1080），比本幕时长多渲 0.5 秒：
     视频在本幕内循环时会按时长取模，多出来的半秒保证动画不会在本幕结束前回卷
   - 生成记录存在 slide.raea：改了时长 / 拖了视窗之后，折叠条上提示要不要重新生成
   ========================================================================= */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
  const SB = () => window.StudioBridge;
  const OUT_WIDTH = 1080;   // 舞台画布宽 1080，视窗最宽 1020，够用
  const TAIL = 0.5;         // 比本幕时长多渲的秒数
  const LS_OPEN = "raibbit_anim_open";

  const ui = { templates: [], tplId: "", engine: null, busy: false, ac: null, slideIdx: -1, slideId: null, values: {}, open: false, timer: null, t0: 0 };

  async function api(path, opts) {
    const r = await fetch(path, opts);
    const txt = await r.text();
    let data = null;
    try { data = txt ? JSON.parse(txt) : null; } catch (e) { /* 非 JSON 响应按状态码报错 */ }
    if (!r.ok) {
      const e = new Error((data && data.error) || `HTTP ${r.status}`);
      if (data && Array.isArray(data.missing)) e.missing = data.missing;
      throw e;
    }
    return data;
  }

  /** 从素材库取文件：同源地址，交给工坊的加载函数不会污染画布 */
  async function fileFromAsset(id) {
    const meta = (await api(`/api/assets/${id}`)).asset;
    const blob = await (await fetch(`/api/assets/${id}/file`)).blob();
    return { file: new File([blob], meta.name, { type: meta.mime || blob.type }), meta };
  }

  function toast(msg, type) {
    if (SB()) SB().toast(msg, type);
  }

  /* ------------------------------------------------------------------ 读本幕文案 */
  /** 本幕的生成记录：只有这一幕现在播的仍是那次生成的视频时才算数（换了别的素材就作废） */
  const animOf = (sl) => {
    const r = sl && sl.raea;
    return r && sl.mediaType === "video" && sl.videoEl && sl.srcName === r.assetName ? r : null;
  };

  const cut = (text, max) => {
    const chars = Array.from(String(text || "").replace(/\s+/g, " ").trim());
    if (chars.length <= max) return chars.join("");
    const head = chars.slice(0, max - 1).join("");
    // 尽量停在标点上，读起来才像一句完整的话
    const at = Math.max(head.lastIndexOf("，"), head.lastIndexOf("、"), head.lastIndexOf("；"), head.lastIndexOf("："));
    return at >= Math.floor(max * 0.5) ? head.slice(0, at) : head + "…";
  };

  /** 文案里「像数据」的数字，可带单位。年份不算数据，在 numbersIn 里排除 */
  const NUM_RE = /(-?\d+(?:\.\d+)?)\s*(%|％|个百分点|倍|万亿|千亿|百亿|千万|百万|亿美元|万元|万人|亿|万|kg|km|mg|ml|公里|千米|米|岁|个月|年|周|天|小时|分钟|人|例|名|只|项|次|美元|元|度)?/g;
  function numbersIn(text) {
    const out = [];
    for (const m of String(text || "").matchAll(NUM_RE)) {
      const n = Number(m[1]);
      if (!Number.isFinite(n)) continue;
      const unit = m[2] === "％" ? "%" : m[2] || "";
      if (unit === "年" && n >= 1800 && n <= 2100) continue;              // 「2025 年」是年份
      if (!unit && m[1].length === 4 && n >= 1800 && n <= 2100) continue; // 裸年份
      out.push({ value: n, unit, decimals: (m[1].split(".")[1] || "").length });
    }
    return out;
  }

  const sameNum = (a, b) => !!a && !!b && a.unit === b.unit && Math.abs(a.value - b.value) < 1e-9;

  /** 从一段文字里挑「最像结论」的数字：和 want 相同的优先，其次百分数 > 带单位 > 裸数字 */
  function pickNumber(text, want) {
    const list = numbersIn(text);
    if (!list.length) return null;
    return (want && list.find((x) => sameNum(x, want))) || list.find((x) => x.unit === "%") || list.find((x) => x.unit) || list[0];
  }

  function readSlide(sl) {
    const strip = (s) => (SB() && SB().stripMarkup ? SB().stripMarkup(s) : String(s || "")).trim();
    const raw = String((sl && sl.copy) || "");
    // 首行的 [红]钩子[/红] 是钩子（4P 灌入和审核台都按这个约定写）
    const m = /^\s*\[红\]([\s\S]*?)\[\/红\]\s*\n?/.exec(raw);
    const hook = m ? strip(m[1]) : "";
    const body = strip(m ? raw.slice(m[0].length) : raw);
    const sentences = body.split(/[。！？!?；;\n]+/).map((s) => s.trim()).filter(Boolean);
    const name = String((sl && sl.name) || "").replace(/^P\d+\s*/, "").trim();
    return { hook, body, sentences, title: hook || sentences[0] || name };
  }

  /** 拆成几条短句：句子不够就用钩子、再不够按逗号拆 */
  function linesOf(info, maxLines, each) {
    let list = info.sentences.slice();
    if (list.length < 2 && info.hook) list = [info.hook].concat(list);
    if (list.length < 2) list = info.body.split(/[，,]/).map((s) => s.trim()).filter(Boolean);
    return list.slice(0, maxLines).map((s) => cut(s, each)).filter(Boolean);
  }

  /** 按本幕文案给模板各栏预填。只搬运文案里已有的内容，不替用户编数据；填不出的留空 */
  function suggest(tpl, info) {
    const v = {};
    for (const p of tpl.props) v[p.key] = p.default == null ? "" : String(p.default);
    const set = (k, val) => { if (tpl.props.some((p) => p.key === k)) v[k] = val; };
    const num = pickNumber(info.body) || pickNumber(info.hook);

    if (tpl.id === "stat-card") {
      // 钩子里有数字就以它为准：钩子就是这一幕的核心结论，正文里的样本量之类是次要数字
      const want = pickNumber(info.hook);
      const num = pickNumber(info.body, want) || want;
      if (num) {
        set("value", String(num.value));
        set("unit", num.unit);
        set("decimals", String(Math.min(2, num.decimals)));
        if (num.unit === "%" && num.value >= 0 && num.value <= 100) set("bar", String(Math.round(num.value * 10) / 10));
        // 结论 = 带这个数字的那一小句；太短就带上前半句
        let label = "";
        let hit = "";
        for (const s of info.sentences) {
          const parts = s.split(/[，,]/);
          const i = parts.findIndex((c) => numbersIn(c).some((x) => sameNum(x, num)));
          if (i < 0) continue;
          hit = s;
          const from = Math.max(0, parts[i].trim().length < 14 ? i - 1 : i);
          label = parts.slice(from, i + 1).join("，");
          break;
        }
        set("label", cut(label || info.sentences[0] || info.hook, 40));
        // 引导词用钩子；钩子就是带数字那句时，退而取另一句
        const kicker = info.hook && info.hook !== hit ? info.hook : info.sentences.find((s) => s !== hit) || "";
        set("kicker", cut(kicker, 18));
      } else {
        set("text", cut(info.hook || info.sentences[0] || "", 10));
        set("label", cut(info.sentences[0] || info.hook, 40));
      }
    } else if (tpl.id === "bullet-list") {
      set("title", cut(info.hook, 16));
      set("items", linesOf(info, 4, 56).join("\n"));
    } else if (tpl.id === "steps") {
      set("title", cut(info.hook, 16));
      set("steps", linesOf(info, 4, 38).join("\n"));
    } else if (tpl.id === "versus") {
      set("title", cut(info.hook, 18));
      // 前两句带数字的话分别做左右两组：数字前面的半句当名称
      const pair = info.sentences.map((s) => ({ s, n: pickNumber(s) })).filter((x) => x.n).slice(0, 2);
      if (pair.length === 2) {
        [["left", pair[0]], ["right", pair[1]]].forEach(([side, x]) => {
          const at = x.s.search(/-?\d/);
          set(`${side}Title`, cut(x.s.slice(0, at).replace(/^[而但不过可是却]{1,2}/, ""), 10));
          set(`${side}Value`, `${x.n.value}${x.n.unit}`);
        });
      }
    } else {
      // 自定义模板（另存的 / AI 写的）：按字段名猜；猜不出就留空
      for (const p of tpl.props) {
        const tag = `${p.key} ${p.label}`;
        if (/title|标题|kicker|引导/i.test(tag)) v[p.key] = cut(info.hook || info.title, p.maxLen || 16);
        else if (p.type === "number") v[p.key] = num ? String(num.value) : "";
        else if (/note|出处|来源|source/i.test(tag)) v[p.key] = "";
        else if (/items|要点|steps|步骤|lines|列表/i.test(tag)) v[p.key] = linesOf(info, 4, 40).join("\n");
        else v[p.key] = cut(info.sentences[0] || info.body, Math.min(p.maxLen || 40, p.type === "textarea" ? 120 : 20));
      }
    }
    return v;
  }

  /* ------------------------------------------------------------------ 出片方案 */
  /** 视窗里的画面区（工坊在视窗四边各留 8px 衬边）；尺寸取偶数，视频编码要求 */
  function plan(sl) {
    const st = SB().getState();
    const w = Math.max(160, st.win.w - 16);
    const h = Math.max(90, st.win.h - 16);
    const height = Math.round(OUT_WIDTH * (h / w) / 2) * 2;
    const seconds = Math.min(30, Math.max(0.5, Number((Number(sl.dur) + TAIL).toFixed(2))));
    return { width: OUT_WIDTH, height, seconds };
  }

  /** 生成之后本幕改过时长或视窗：视频会比本幕短（循环时回卷）或比例对不上 */
  function isStale(rec, sl) {
    if (Number(sl.dur) > rec.seconds - 0.05) return true;
    const now = plan(sl);
    return Math.abs(now.height / now.width - rec.height / rec.width) > 0.02;
  }

  /* ==================================================================
     自动出片：从每幕文案选模板 + 生成参数（复用上面的 readSlide / numbersIn）
     ================================================================== */
  /** readSlide 的 sentences 兜底（自动选模板 / 造参数都要用） */
  const readInfo = (sl) => { const info = readSlide(sl); if (!Array.isArray(info.sentences)) info.sentences = []; return info; };

  /** 模型给的 card.type → 模板 id（默认走彩色插画，对齐参考爆款；深色 HUD 保留为备选） */
  const CARD_TYPE_MAP = {
    metric: "illu-data", compare: "illu-experiment", flow: "illu-flow",
    table: "illu-data", chart: "illu-data"
  };

  // 旧选题示例词：模型若把字段说明里的示例照抄进 card，就会出现这些词，而本次正文没有 → 判为串题，弃用该 card。
  const STALE_TOPIC_RE = /寿命改写|端粒|表观遗传|器官移植|猪肾|脑死亡受体|存活\s*4\s*个月|活神经元|脑机接口|染发|eHAIR|恐狼以外的/;
  function cardOffTopic(card, info) {
    if (!card || typeof card !== "object") return false;
    const joined = Object.values(card).map((v) => Array.isArray(v) ? v.join(" ") : String(v)).join(" ");
    if (!STALE_TOPIC_RE.test(joined)) return false;
    // 本次正文若确实写了这些词（比如这次真做脑机接口），就不算串题
    const bodyText = `${info.hook || ""} ${info.body || ""}`;
    const hits = joined.match(new RegExp(STALE_TOPIC_RE.source, "g")) || [];
    return hits.some((w) => !bodyText.includes(w));
  }

  /** 把模型给的结构化 card 变成模板 props（短词+数字，质量远好于从正文硬抽） */
  function propsFromCard(tpl, card, info) {
    const v = {};
    for (const p of tpl.props) v[p.key] = p.default == null ? "" : String(p.default);
    const set = (k, val) => {
      if (!tpl.props.some((p) => p.key === k)) return;
      if (val == null) return;
      const s = Array.isArray(val) ? val.map((x) => String(x).trim()).filter(Boolean).join("\n") : String(val).trim();
      if (s) v[k] = s;
    };
    const src = kitStrSafe(card.source || "", 24) || kitStrSafe(card.note || "", 24);
    // 图形字段：印章标签 + 底部声明条（所有模板通用）
    set("stamp", kitStrSafe(card.stamp || "", 8));
    set("disclaimer", kitStrSafe(card.disclaimer || "本文为科技前沿资讯科普，不构成医疗建议", 60));

    // ---- 彩色插画模板（对齐参考爆款）----
    if (tpl.id === "illu-experiment") {
      set("title", cut(card.kicker || info.hook || "", 16));
      set("leftTitle", cut(card.leftTitle || "", 12));
      set("leftNote", cut(card.leftNote || card.leftValue || "", 14));
      set("rightTitle", cut(card.rightTitle || "", 12));
      set("rightNote", cut(card.rightNote || card.rightValue || "", 14));
      set("note", src);
    } else if (tpl.id === "illu-data") {
      set("title", cut(card.kicker || info.hook || "", 16));
      // 把 card 的数字变成「标签|数值|说明」多行：优先 rows，其次 metric 的 value+label
      let lines = [];
      if (Array.isArray(card.rows) && card.rows.length) {
        lines = card.rows.slice(0, 3).map((r) => {
          const m = String(r).split(/[:：|]/);
          return `${cut(m[0] || "", 10)}|${cut(m[1] || "", 14)}|${cut(m[2] || card.label || "", 24)}`;
        });
      } else if (card.value != null && card.value !== "") {
        lines = [`${cut(card.label || "关键数据", 10)}|${cut(String(card.value) + (card.unit || ""), 14)}|${cut(info.hook || "", 24)}`];
      }
      if (lines.length) set("cards", lines.join("\n"));
      set("note", src);
    } else if (tpl.id === "illu-flow") {
      set("title", cut(card.kicker || info.hook || "", 16));
      // 提示词让模型给「名称:说明」，模板按「名称|说明」解析：统一成竖线（只换第一个冒号）
      const rawSteps = Array.isArray(card.steps) ? card.steps : String(card.steps || "").split(/\n+/);
      const steps = rawSteps.map((s) => String(s).trim()).filter(Boolean).slice(0, 4)
        .map((s) => (/[|｜]/.test(s) ? s : s.replace(/[:：]/, "|")));
      if (steps.length) set("steps", steps.join("\n"));
      set("note", src);
    } else if (tpl.id === "dash-metric") {
      set("kicker", cut(card.kicker || info.hook || "", 18));
      set("value", card.value); set("unit", card.unit); set("decimals", card.decimals);
      set("label", cut(card.label || "", 40));
      set("rows", Array.isArray(card.rows) ? card.rows.slice(0, 3).map((r) => String(r).replace(/[|｜]/g, ":")).join("\n") : card.rows);
      if (card.bar != null && card.bar !== "") set("bar", card.bar);
      set("note", src);
    } else if (tpl.id === "dash-compare") {
      set("title", cut(card.kicker || info.hook || "", 18));
      set("leftTitle", cut(card.leftTitle || "", 10)); set("leftValue", cut(card.leftValue || "", 12)); set("leftNote", cut(card.leftNote || "", 26));
      set("rightTitle", cut(card.rightTitle || "", 10)); set("rightValue", cut(card.rightValue || "", 12)); set("rightNote", cut(card.rightNote || "", 26));
      set("note", src);
    } else if (tpl.id === "dash-flow") {
      set("title", cut(card.kicker || info.hook || "", 16));
      set("steps", Array.isArray(card.steps) ? card.steps.slice(0, 4).join("\n") : card.steps);
      set("note", src);
    } else if (tpl.id === "dash-table") {
      set("title", cut(card.kicker || info.hook || "", 16));
      set("headers", Array.isArray(card.headers) ? card.headers.slice(0, 3).join(",") : card.headers);
      set("rows", Array.isArray(card.rows) ? card.rows.slice(0, 5).join("\n") : card.rows);
      if (card.highlight != null && card.highlight !== "") set("highlight", card.highlight);
      set("note", src);
    } else if (tpl.id === "dash-chart") {
      set("title", cut(card.kicker || info.hook || "", 16));
      set("values", Array.isArray(card.values) ? card.values.join(",") : card.values);
      set("bars", Array.isArray(card.bars) ? card.bars.join(",") : card.bars);
      set("label", cut(card.label || "", 40));
      set("note", src);
    }
    return finishProps(tpl, v, info);
  }
  /** 按文案特征挑深色仪表盘模板：对照 / 流程 / 图表 / 数据卡 / 表格 */
  function pickTemplate(info) {
    const text = `${info.title || ""} ${info.body || ""}`;
    const has = (re) => re.test(text);
    // 只能从文案里抽到 ≥2 个真实步骤才配流程卡；单独一个「阶段」字样（如「现阶段」）不算
    const stageHits = (text.match(/(?:起步|阶段[一二三四1-4]|第一步|第二步|第三步|先[^\n，。]{1,12}再|然后|最终|路径|→)/g) || []).length;
    // 默认走彩色插画（对齐参考爆款）；按文案特征选场景
    // 开放式收尾（「是 A 还是 B」「你怎么看」）用彩色实验双面板呈现两个选项
    if (has(/(是.{1,20}还是|还是.{1,20}\？|A\s*\/\s*B|二选一|你怎么看|前景如何)/)) return "illu-experiment";
    if (has(/(对照|vs|VS|相比| versus|有创|无创|之前|之后|实验组|对照组|两类|两种|两组|双盲)/)) return "illu-experiment";
    if (stageHits >= 2 && has(/(步骤|流程|阶段|先.{0,8}再|然后|最终|起步|验证|推广|路径|→)/)) return "illu-flow";
    // 有数字就用彩色数据卡（图文一一映射：正文的数字翻成卡片）
    if (pickNumber(info.hook) || pickNumber(info.body)) return "illu-data";
    return "illu-data";
  }

  /** 给自动模板造 props；只用文案里抽得出来的信息，不编造数据 */
  function autoProps(tpl, info, caption) {
    const v = {};
    for (const p of tpl.props) v[p.key] = p.default == null ? "" : String(p.default);
    const set = (k, val) => { if (tpl.props.some((p) => p.key === k) && val != null && String(val).trim()) v[k] = val; };
    const num = pickNumber(info.hook) || pickNumber(info.body);
    // caption 是 LLM 的画面提示，里面常夹着「示意图」等描述；只取看起来像出处的短片段，当作卡片右上角的 note
    let src = kitStrSafe(caption, 30);
    // 期刊取全称（「Nature Biomedical Engineering」「《自然·生物医学工程》」），不只取第一个词；「Smith, 2025」这类作者 + 年份也认
    const cap = String(caption || "");
    const doc = cap.match(/《[^》\n]{1,30}》/) ||
      cap.match(/\b(?:Nature|Science|Cell|NEJM|JAMA|Lancet|PNAS|BMJ)\b(?:\s+(?:[A-Z][A-Za-z]*|of|and|the|&))*/) ||
      cap.match(/(Nature|Science|Cell|NEJM|JAMA|柳叶刀|doi|DOI|arXiv|[A-Z][a-z]+,\s*20\d\d)/i);
    if (doc) src = kitStrSafe(doc[0].replace(/(?:\s+(?:of|and|the|&))+$/i, ""), 24);
    const note = src || "";
    const first = info.sentences && info.sentences[0] ? info.sentences[0] : (info.body || info.hook || "");

    if (tpl.id === "dash-metric") {
      const want = pickNumber(info.hook);
      const n = pickNumber(info.body, want) || want;
      if (n) {
        set("value", String(n.value)); set("unit", n.unit);
        set("decimals", String(Math.min(2, n.decimals)));
        if (n.unit === "%" && n.value >= 0 && n.value <= 100) set("bar", String(Math.round(n.value * 10) / 10));
        let label = first;
        for (const s of (info.sentences || [])) {
          const parts = s.split(/[，,]/);
          const i = parts.findIndex((c) => numbersIn(c).some((x) => sameNum(x, n)));
          if (i >= 0) { label = parts.slice(Math.max(0, i - 1), i + 1).join("，"); break; }
        }
        set("label", cut(label, 40));
        set("kicker", cut(info.hook || info.title, 18));
      } else {
        set("text", cut(info.hook || first, 8)); set("label", cut(first, 40));
      }
      set("note", note);
      // 侧栏：从其余句子里抽「名称:数字」最多三条
      const rows = (info.sentences || []).slice(0, 3).map((s, i) => {
        const nn = pickNumber(s);
        const name = cut(s.replace(/-?[\d,]+(\.\d+)?\s*[^\s，。]*[^\s]*/g, "").trim(), 8) || `要点${i + 1}`;
        return nn ? `${name}:${nn.value}${nn.unit}` : "";
      }).filter(Boolean).slice(0, 3);
      if (rows.length) set("rows", rows.join("\n"));
    } else if (tpl.id === "dash-compare") {
      set("title", cut(info.hook || info.title, 18));
      const pair = (info.sentences || []).map((s) => ({ s, n: pickNumber(s) })).filter((x) => x.n).slice(0, 2);
      if (pair.length === 2) {
        [["left", pair[0]], ["right", pair[1]]].forEach(([side, x]) => {
          const at = x.s.search(/-?\d/);
          set(`${side}Title`, cut(x.s.slice(0, at).replace(/^[而但不过可是却]{1,2}/, ""), 10));
          set(`${side}Value`, `${x.n.value}${x.n.unit}`);
          set(`${side}Note`, cut(x.s.slice(at).replace(/^-?[\d,\.]+[^\s，。]*/, "").trim(), 24));
        });
      } else {
        set("leftTitle", "此前"); set("leftValue", cut(info.sentences[0] || "", 10));
        set("rightTitle", "现在"); set("rightValue", cut(info.sentences[1] || first, 10));
      }
      set("note", note);
    } else if (tpl.id === "dash-flow") {
      set("title", cut(info.hook || info.title, 16));
      let lines = (info.sentences || []).slice(0, 4).map((s, i) => {
        const p = s.split(/[：:]/);
        return p.length > 1 && p[0].length <= 10 ? `${cut(p[0], 10)}:${cut(p.slice(1).join("："), 34)}` : `要点${i + 1}:${cut(s, 34)}`;
      }).filter((l) => l.split(":")[1]);
      // 少于两个真实步骤时，用钩子 + 正文首句兜底，保证面板不会只剩一个空节点
      if (lines.length < 2) lines = [`结论:${cut(info.hook || info.title || first, 34)}`, `依据:${cut(first, 34)}`];
      set("steps", lines.slice(0, 4).join("\n"));
      set("note", note);
    } else if (tpl.id === "dash-chart") {
      set("title", cut(info.hook || info.title, 16));
      const numsAll = [];
      for (const s of (info.sentences || [])) { const n = pickNumber(s); if (n && n.value >= 0 && n.value <= 100) numsAll.push(Math.round(n.value)); }
      if (numsAll.length >= 2) { set("values", numsAll.join(",")); set("bars", numsAll.slice(0, 4).join(",")); }
      set("label", cut(first, 40)); set("note", note);
    } else if (tpl.id === "dash-table") {
      set("title", cut(info.hook || info.title, 16));
      const rows = (info.sentences || []).slice(0, 5).map((s, i) => {
        const n = pickNumber(s);
        const key = cut(s.replace(/-?[\d,]+(\.\d+)?\s*[^\s，。]*[^\s]*/g, "").trim(), 10) || `要点${i + 1}`;
        return `${key}|${n ? n.value + n.unit : "—"}|${cut(s, 14)}`;
      });
      set("rows", rows.join("\n") || `${cut(first, 10)}|—|${cut(first, 14)}`);
      set("note", note);
    }
    // ---- 彩色插画模板兜底（模型没给 card 时从正文抽）----
    if (tpl.id === "illu-experiment") {
      set("title", cut(info.hook || info.title, 16));
      const two = (info.sentences || []).slice(0, 2);
      set("leftTitle", cut(two[0] ? two[0].split(/[，,：:]/)[0] : "此前", 12));
      set("leftNote", cut(two[0] || first, 14));
      set("rightTitle", cut(two[1] ? two[1].split(/[，,：:]/)[0] : "现在", 12));
      set("rightNote", cut(two[1] || info.hook || first, 14));
      set("note", note);
    } else if (tpl.id === "illu-data") {
      set("title", cut(info.hook || info.title, 16));
      const lines = (info.sentences || []).slice(0, 3).map((s, i) => {
        const n = pickNumber(s);
        const key = cut(s.replace(/-?[\d,]+(\.\d+)?\s*[^\s，。]*[^\s]*/g, "").trim(), 10) || `要点${i + 1}`;
        return `${key}|${n ? n.value + n.unit : "—"}|${cut(s, 20)}`;
      });
      set("cards", lines.join("\n") || `${cut(info.hook || first, 10)}|—|${cut(first, 20)}`);
      set("note", note);
    } else if (tpl.id === "illu-flow") {
      set("title", cut(info.hook || info.title, 16));
      let lines = (info.sentences || []).slice(0, 4).map((s, i) => {
        const p = s.split(/[：:]/);
        return p.length > 1 && p[0].length <= 10 ? `${cut(p[0], 10)}|${cut(p.slice(1).join("："), 34)}` : `阶段${i + 1}|${cut(s, 34)}`;
      });
      if (lines.length < 2) lines = [`结论|${cut(info.hook || first, 34)}`, `依据|${cut(first, 34)}`];
      set("steps", lines.slice(0, 4).join("\n"));
      set("note", note);
    }
    return finishProps(tpl, v, info);
  }

  /* ------------------------------------------------------------------ 视觉宽度 + 词边界截断 */
  /** 视觉宽度：半角（charCode < 128）记 0.5，其余记 1（与 shell.js 的 titleLen 同一约定） */
  function vwOf(s) {
    let n = 0;
    for (const ch of String(s == null ? "" : s)) n += ch.charCodeAt(0) < 128 ? 0.5 : 1;
    return n;
  }
  /** 半角非空白字符：拉丁词、数字和夹在中间的标点（0.70、COVID-19）算一个词，不从中间断开 */
  const isTok = (ch) => !!ch && ch.charCodeAt(0) < 128 && !/\s/.test(ch);
  /** 按视觉宽度截到 max（含「…」）：切点落在拉丁词 / 数字中间（或数字和「万/亿/％」之间）就退到前一个空格或中英文边界；
   *  退完末尾是 of / the 这类虚词、或留下没配对的「《」，一并去掉；整段只有一个超长词时只能硬切 */
  function clipW(text, max) {
    const s = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
    if (!(max > 0) || vwOf(s) <= max) return s;
    const chars = Array.from(s);
    let i = 0;
    let w = 0;
    while (i < chars.length && w + vwOf(chars[i]) <= max - 1) { w += vwOf(chars[i]); i++; }   // 留 1 给「…」
    const glued = (k) => (isTok(chars[k - 1]) && isTok(chars[k])) || (/\d/.test(chars[k - 1] || "") && /[万亿千百％‰倍]/.test(chars[k] || ""));
    let j = i;
    while (j > 0 && glued(j)) j--;
    if (j === 0) j = i;
    let head = chars.slice(0, j).join("");
    const open = head.lastIndexOf("《");
    if (open > 0 && head.indexOf("》", open) < 0) head = head.slice(0, open);
    const trimEnd = (x) => x.replace(/[\s，、；：,;:·\-—(（《“"「]+$/, "");
    head = trimEnd(head);
    head = trimEnd(head.replace(/(?:\s+(?:of|the|and|for|in|on|at|to|a|an|&))+$/i, "")) || head;
    return head ? head + "…" : "";
  }

  function kitStrSafe(s, max) { return clipW(String(s == null ? "" : s).replace(/[，。！？\n]+$/, "").trim(), max); }

  /* ------------------------------------------------------------------ 数字归一（数据卡整理 / 跨页去重共用） */
  // 「万 / 亿」这类量级折进数值；人 / 名 / 例这类计数单位与无单位算同一种；其余单位（%、年、倍、元…）一致才算同一个数
  const NUM_SCALE = { "万": 1e4, "亿": 1e8, "万亿": 1e12, "千亿": 1e11, "百亿": 1e10, "千万": 1e7, "百万": 1e6, "万元": 1e4, "万人": 1e4, "亿美元": 1e8 };
  const NUM_BASE = { "万元": "元", "亿美元": "美元", "公里": "km", "千米": "km" };
  const COUNT_UNIT = /^(人|万人|例|名|只|项|次)$/;
  const TIME_UNIT = /^(年|个月|周|天|小时|分钟)$/;
  /** 紧挨在数字前面、剥数字时一起去掉的修饰词 */
  const HEDGE_BEFORE = /(?:大约|约为|高达|达到|超过|接近|将近|仅为|仅有|只有|不到|不足|多达|约|达|仅|超|近|≈|~|～)\s*$/;

  /** 文字里「像数据」的数字：NUM_RE + numbersIn 的年份规则，带位置和归一键（「28.4 万」=「28.4万人」，0.7 = 0.70）。
   *  不算粘在拉丁串里的（GPT-4、COVID-19、H5N1、P2、5G）；loose 时不管这条，只给本身就该是数字的 value 栏用 */
  function numHits(text, loose) {
    const s = String(text == null ? "" : text);
    const out = [];
    for (const m of s.matchAll(NUM_RE)) {
      let num = m[1];
      let at = m.index;
      if (num[0] === "-" && /[A-Za-z0-9]/.test(s.charAt(at - 1))) {   // 「5-10」「GPT-4」里的「-」是连字符，不是负号
        if (!loose && /[A-Za-z]/.test(s.charAt(at - 1))) continue;
        num = num.slice(1);
        at += 1;
      }
      const value = Number(num);
      if (!Number.isFinite(value)) continue;
      const unit = m[2] === "％" ? "%" : m[2] || "";
      if (unit === "年" && value >= 1800 && value <= 2100) continue;              // 「2025 年」是年份
      if (!unit && num.length === 4 && value >= 1800 && value <= 2100) continue;  // 裸年份
      const end = m[2] ? m.index + m[0].length : at + num.length;
      if (!loose && (/[A-Za-z]/.test(s.charAt(at - 1)) || (!unit && /[A-Za-z]/.test(s.charAt(end))))) continue;
      const base = NUM_BASE[unit] != null ? NUM_BASE[unit] : (COUNT_UNIT.test(unit) || NUM_SCALE[unit] ? "" : unit);
      const scaled = Number((value * (NUM_SCALE[unit] || 1)).toPrecision(12));
      out.push({ value, unit, key: scaled + "|" + base, disp: num + unit, index: at, end, decimals: (num.split(".")[1] || "").length, time: TIME_UNIT.test(unit) });
    }
    return out;
  }
  const hasKey = (text, key) => numHits(text).some((h) => h.key === key);

  /* ------------------------------------------------------------------ 彩色数据卡统一整理（propsFromCard / autoProps 出参都过一遍） */
  const PLACEHOLDER_VALUE = /^(?:[—–\-－~～]+|无|暂无|待补|未知|请输入数据|N\/?A)?$/i;
  const unitsOf = (s) => (String(s || "").match(/[\u4e00-\u9fff]/g) || []).length + (String(s || "").match(/[A-Za-z]+/g) || []).length;
  const plainOf = (s) => String(s == null ? "" : s).replace(/[\s，。、；：！？,.;:!?…「」“”"'《》（）()·]/g, "");
  /** 剥掉数字后收拾残留：多余空格、空括号、重复 / 落单的标点 */
  function tidy(s) {
    return String(s == null ? "" : s)
      .replace(/\s+/g, " ")
      .replace(/\s*([，。、；：！？）》」』】”])/g, "$1")
      .replace(/([，、；：（《「『【“])\s*/g, "$1")
      .replace(/[（(]\s*[）)]|《\s*》|“\s*”|「\s*」|【\s*】/g, "")
      .replace(/[，、；：,;:]+(?=[，、；：,;:。！？!?])/g, "")
      .replace(/^[\s，。、；：！？,.;:!?·\-—~～|\/]+/, "")
      .replace(/[\s，、；：,;:·\-—~～|\/（(《“「]+$/, "")
      .trim();
  }
  /** 本页正文的句子（不用钩子）：保留句末标点好认问句；以？/ ? 结尾的、含「是…还是」的都不要 */
  function bodySentences(info) {
    const body = String((info && info.body) || "");
    const raw = body.trim() ? (body.match(/[^。！？!?；;\n]+[。！？!?；;]*/g) || []) : ((info && Array.isArray(info.sentences)) ? info.sentences.map(String) : []);
    return raw.map((s) => s.trim()).filter((s) => s && !/[？?]$/.test(s) && !/是.{0,30}还是/.test(s));
  }
  const clausesOf = (s) => String(s || "").replace(/[。！？!?；;]+$/, "").split(/[，,、：:]/).map((c) => c.trim()).filter(Boolean);
  /** 正文里含这个数字（按数值比较）的最短分句，截到视觉宽 ≤ max */
  function descFor(key, info, max) {
    let best = "";
    for (const s of bodySentences(info)) {
      for (const c of clausesOf(s)) if (hasKey(c, key) && (!best || vwOf(c) < vwOf(best))) best = c;
    }
    return best ? clipW(best, max || 14) : "";
  }
  /** 数字卡标签：紧挨数字前面的拉丁词（AUC），否则数字前 2–4 个汉字（去掉 约/达/为/是/的/超/近/仅/用） */
  function labelBefore(text, at) {
    let pre = String(text || "").slice(0, Math.max(0, at || 0)).replace(/\s+$/, "");
    for (let k = 0; k < 4; k++) {
      const next = pre.replace(/(?:大约|约为|高达|达到|超过|接近|将近|仅为|仅有|只有|只占|仅占|约占|不到|不足|多达|共计|总计|合计|[约达为是的超近仅用了着占共≈~～])\s*$/, "").replace(/\s+$/, "");
      if (next === pre) break;
      pre = next;
    }
    const lat = pre.match(/([A-Za-z][A-Za-z0-9\-]*)$/);
    if (lat) return lat[1];
    const han = pre.match(/[\u4e00-\u9fa5]+$/);
    if (!han) return "";
    let w = Array.from(han[0]).slice(-4).join("");
    const stop = Math.max(...Array.from("的是为用在和与及对将被把从让使约达超近仅").map((c) => w.lastIndexOf(c)));
    if (stop >= 0) w = w.slice(stop + 1);
    return Array.from(w).length >= 2 ? w : "";
  }
  function labelFromBody(key, info) {
    for (const s of bodySentences(info)) {
      const h = numHits(s).find((x) => x.key === key);
      if (h) return labelBefore(s, h.index);
    }
    return "";
  }
  /** 问句 / 钩子不配当数据卡的说明 */
  function isHooky(desc, info) {
    const d = String(desc || "").trim();
    if (!d) return false;
    if (/[？?]\s*$/.test(d) || /是.{0,20}还是/.test(d) || /[吗呢]\s*$/.test(d)) return true;
    const p = plainOf(d);
    const hook = plainOf(info && info.hook);
    return !!hook && !!p && (hook === p || (p.length >= 4 && hook.includes(p)) || p.includes(hook));
  }
  /** value 只留「数字+单位」（NUM_RE 第一处）；剥下来的词（「患者」「AUC」）交给 label，「约」这类修饰词丢掉 */
  function splitValue(raw) {
    const s = String(raw == null ? "" : raw).trim();
    const h = numHits(s, true)[0];
    if (!h) return null;
    // 第 4 轮：分数（2/3、1／4）整体当数值，不再只取分子（「回升约2/3」不会变成「2」）
    const frac = s.slice(h.index).match(/^(\d+)\s*[/／]\s*(\d+)(?![\d.])/);
    const end = frac ? h.index + frac[0].length : h.end;
    const before = s.slice(0, h.index).replace(HEDGE_BEFORE, "");
    const after = s.slice(end).replace(/^\s*(?:左右|以上|以内|以下)/, "");
    return { hit: h, value: frac ? frac[1] + "/" + frac[2] : h.disp, rest: tidy(before + " " + after) };
  }
  /** 从本页正文补数字卡：优先小数、%、万、亿、倍；不要年份（numHits 已排除），也不要「5 年内」这类时间窗口（正文只有这一个数字时除外） */
  function addBodyCards(rows, info, want) {
    const all = [];
    for (const s of bodySentences(info)) for (const h of numHits(s)) all.push({ s, h });
    const body = String((info && info.body) || "") || ((info && info.sentences) || []).join("。");
    const distinct = new Set(numHits(body).map((h) => h.key)).size;
    const strong = (h) => h.decimals > 0 || /^(%|个百分点|倍)$/.test(h.unit) || !!NUM_SCALE[h.unit];
    const cands = all.filter(({ h }) => !(h.time && distinct > 1)).sort((a, b) => (strong(b.h) ? 1 : 0) - (strong(a.h) ? 1 : 0));
    const seen = new Set(rows.map((r) => r.key).filter(Boolean));
    for (const { s, h } of cands) {
      if (rows.length >= want) break;
      if (seen.has(h.key)) continue;
      seen.add(h.key);
      rows.push({ label: labelBefore(s, h.index) || "关键数据", value: h.disp, desc: captionOr(h.key, info, 14, labelBefore(s, h.index) || "关键数据"), key: h.key });
    }
  }
  /** 说明栏截短：超宽时优先断在动词/连词前（「名患者的眼底照片 | 训练…」），再去掉尾巴上的「的」、连词和时间副词；断不开才硬截加「…」，且不切半个拉丁词 */
  function cutCaption(text, maxW) {
    const t = String(text == null ? "" : text).replace(/\s+/g, " ").trim().replace(/^[，,、：:；;。\s]+|[，,、：:；;。\s]+$/g, "").replace(/^(?:而且|并且|是|为|的|了)+/, "");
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
  /** 数据卡说明：像参考片那样接着大数字往下读（「28.4万」+「名患者的眼底照片」），不重复本卡数字，也不和标签说同一句话。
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
  /** 彩色数据卡（每行 label|value|desc）统一整理：value 只留数字+单位、desc 换成正文里含该数字的最短分句、不足 2 张从正文补 */
  function fixCards(cards, info) {
    const src = String(cards == null ? "" : cards);
    const rows = [];
    for (const ln of src.split(/\n+/).map((x) => x.trim()).filter(Boolean)) {
      const p = ln.split(/[|｜]/);
      let label = tidy(p[0]);
      let value = String(p[1] == null ? "" : p[1]).trim();
      let desc = p.slice(2).join("|").trim();
      const sv = splitValue(value);
      if (!sv) {
        if (PLACEHOLDER_VALUE.test(value)) continue;   // 「—」占位卡：有真数字卡时不要它
        rows.push({ label, value, desc: isHooky(desc, info) ? "" : desc, key: "" });
        continue;
      }
      if (rows.some((r) => r.key === sv.hit.key)) continue;   // 同一个数字只要一张卡
      value = sv.value;
      if (sv.rest) {
        const glue = /[A-Za-z0-9]$/.test(label) && /^[A-Za-z0-9]/.test(sv.rest) ? " " : "";
        if (!label) label = sv.rest;
        /* label 已有就不再拼剥下来的词（「眼底照片患者」读着别扭），这层意思交给 desc */
      }
      // 没有标签、或标签是半句话（从正文硬抽时常见）：按正文里这个数字前面的词重取
      if (!label || vwOf(label) > 8) label = labelFromBody(sv.hit.key, info) || "关键数据";
      const found = captionFor(sv.hit.key, info, 14, desc, label) || descFor(sv.hit.key, info, 14);
      if (found) desc = found;
      else if (isHooky(desc, info)) desc = "";
      rows.push({ label, value, desc, key: sv.hit.key });
    }
    if (rows.length < 2) addBodyCards(rows, info, 2);
    if (!rows.length) return src;   // 正文里也没有能用的数字：保持原样
    return rows.slice(0, 3).map((r) => `${r.label}|${r.value}|${r.desc}`).join("\n");
  }
  /** 出参统一后处理（propsFromCard / autoProps 两条路径都过）：目前只整理彩色数据卡 */
  function finishProps(tpl, v, info) {
    try {
      if (tpl && tpl.id === "illu-data" && v && v.cards != null) v.cards = fixCards(v.cards, info || {});
    } catch (e) { console.warn("[raibbit-anim] 数据卡整理失败，保留原参数", e); }
    return v;
  }

  /* ------------------------------------------------------------------ 跨页数字去重（渲染前兜底） */
  const LIST_MIN = { cards: 1, steps: 2 };   // 列表删行后至少留几行
  const SCALAR_KEYS = /^(leftTitle|leftNote|rightTitle|rightNote|label)$/;
  const rowsOf = (v) => String(v == null ? "" : v).split(/\n+/).map((x) => x.trim()).filter(Boolean);
  /** 参与统计的栏：数据卡 / 流程两种列表，加左右面板这类标量；title、note（出处）不算也不改 */
  function numKeysOf(plan) {
    const p = (plan && plan.props) || {};
    return Object.keys(p).filter((k) => (LIST_MIN[k] || SCALAR_KEYS.test(k)) && (typeof p[k] === "string" || typeof p[k] === "number"));
  }
  /** 一行拆成几段：数据卡「标签|数值|说明」；流程「名称|说明」或「名称:说明」 */
  function rowParts(row, kind) {
    const raw = String(row == null ? "" : row);
    if (kind === "steps" && !/[|｜]/.test(raw)) {
      const ci = raw.search(/[:：]/);
      return ci > 0 ? [raw.slice(0, ci), raw.slice(ci + 1)] : [raw];
    }
    return raw.split(/[|｜]/);
  }
  const cardValued = (row) => { const v = String(rowParts(row, "cards")[1] || "").trim(); return !!v && !PLACEHOLDER_VALUE.test(v); };
  /** 剥掉指定的数字（keys 为空就全剥），连同单位、紧挨的 约/达/仅/超/近/≈/~、后面衔接的「的」，再收拾标点空格 */
  /** 去重只管「数据」：时间窗口（68 周、1 年后、3 个月）和分数（2/3）是背景信息，跨页出现不算重复，也不剥 */
  function dedupable(text, h) {
    const s = String(text == null ? "" : text);
    const at = Math.max(0, (h && h.index) || 0);
    const m = s.slice(at).match(/^-?\d+(?:\.\d+)?/);
    const end = at + (m ? m[0].length : 0);
    if (/[/／]\s*$/.test(s.slice(0, at)) || /^\s*[/／]\s*\d/.test(s.slice(end))) return false;
    if (/^\s*(?:周|个月|月|年|天|日|小时|分钟|秒)/.test(s.slice(end))) return false;
    return true;
  }
  /** 剥数字后收拾残局：汉字间多余的空格并掉、连着的符号只留最后一个、两头挂着的 + / 、 去掉（「需饮食运动+」→「需饮食运动」，「反弹 / +胃肠反应」→「反弹+胃肠反应」） */
  function stripNums(text, keys) {
    const src = String(text == null ? "" : text);
    const out = String(stripNums0(src, keys));
    if (out === src) return out;
    return out
      .replace(/([\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, "$1")
      .replace(/(?:\s*[+＋/／&、，,]\s*){2,}/g, (m) => m.trim().slice(-1))
      .replace(/^[\s+＋/／&、，,]+|[\s+＋/／&、，,]+$/g, "")
      .replace(/\s{2,}/g, " ")
      .trim();
  }
  function stripNums0(text, keys) {
    const s = String(text == null ? "" : text);
    const hits = numHits(s).filter((h) => !keys || (keys.has(h.key) && dedupable(s, h)));   // 第 4 轮：时间窗口、分数（2/3）里的同一个数不剥
    if (!hits.length) return s;
    let out = "";
    let at = 0;
    for (const h of hits) {
      if (h.index < at) continue;
      const pre = s.slice(at, h.index);
      const m = pre.match(HEDGE_BEFORE);
      out += (m ? pre.slice(0, pre.length - m[0].length) : pre) + " ";
      const post = s.slice(h.end).match(/^\s*(?:左右|以上|以内|以下)?的?/);
      at = h.end + (post ? post[0].length : 0);
    }
    return tidy(out + s.slice(at));
  }
  function stripRow(row, keys, kind) {
    return rowParts(row, kind).map((x) => { const y = stripNums(x, keys); return y !== x && unitsOf(y) < 1 ? "" : y; }).join("|");
  }
  /** 一段文字剥完数字还读得通（第 4 轮·保守）：至少 minUnits 个汉字或拉丁词；不以标点开头、不以连接标点结尾；不剩落单的「约 / 达 / 仅…」；没有空括号 */
  function partReads(text, minUnits) {
    const s = tidy(text);
    if (!s || unitsOf(s) < minUnits) return false;
    if (/^[，。、；：,.;:!?！？)）\]】]/.test(s) || /[，、；：,;:(（《“\[【]$/.test(s)) return false;
    if (/(^|[^\u4e00-\u9fff])[约达仅超近≈~]$|^[约达仅超近≈~]/.test(s)) return false;
    return !/[（(]\s*[）)]/.test(s);
  }

  /** 一行剥完还读得通：数据卡还得有数值、标签不能空；流程的名称不能空；改动过的段要读得通（说明剥空了可以） */
  function rowReads(row, cut, kind) {
    const a = rowParts(row, kind);
    const b = rowParts(cut, kind);
    if (kind === "cards" && (!cardValued(cut) || !tidy(b[0] || ""))) return false;
    if (kind === "steps" && !tidy(b[0] || "")) return false;
    return b.every((x, j) => x === a[j] || (j > 0 && !tidy(x)) || partReads(x, 2));
  }

  /** 列表删行（第 4 轮·保守）：只删「行里能去重的数字都在别页留着」的行；数据卡至少留 1 张有数值的卡、流程至少留 2 步，先删剥完最没内容的。
   *  删不了的行剥完读得通才剥，读不通就原样保留——宁可留一处重复，也不出残句、不删空列表、不换模板。返回是否改动 */
  function dropRows(p, key, keys, act) {
    const rows = rowsOf(p.props[key]);
    const bad = [];
    rows.forEach((r, i) => {
      const hits = numHits(r).filter((h) => dedupable(r, h));
      if (!hits.some((h) => keys.has(h.key))) return;
      const cut = stripRow(r, keys, key);
      const a = rowParts(r, key);
      const changed = rowParts(cut, key).some((x, j) => x !== a[j]);
      bad.push({ i, cut, changed, score: unitsOf(rowParts(cut, key).join("")), whole: hits.every((h) => keys.has(h.key)) });
    });
    if (!bad.length) return false;
    const min = LIST_MIN[key] || 1;
    const drop = new Set();
    for (const x of bad.slice().sort((m, n) => m.score - n.score)) {
      if (!x.whole) continue;
      const left = rows.filter((r, i) => i !== x.i && !drop.has(i));
      if (left.length < min || (key === "cards" && !left.some(cardValued))) continue;
      drop.add(x.i);
    }
    let stripped = 0;
    let kept = 0;
    const out = [];
    rows.forEach((r, i) => {
      if (drop.has(i)) return;
      const x = bad.find((y) => y.i === i);
      if (!x) out.push(r);
      else if (x.changed && rowReads(r, x.cut, key)) { out.push(x.cut); stripped++; }
      else { out.push(r); kept++; }
    });
    p.props[key] = out.join("\n");
    if (drop.size) act.push(`P${p.i + 1}.${key} 删 ${drop.size} 行`);
    if (stripped) act.push(`P${p.i + 1}.${key} 剥数字 ${stripped} 行`);
    if (kept) act.push(`P${p.i + 1}.${key} 保留 ${kept} 行（删了会空、剥了读不通）`);
    return drop.size + stripped > 0;
  }

  /** 列表删空了：数据卡一张有数值的都不剩 / 流程一步都不剩 */
  function listEmpty(p, key) {
    const rows = rowsOf(p.props[key]);
    return key === "cards" ? !rows.some(cardValued) : !rows.some((r) => rowParts(r, key).some((x) => x.trim()));
  }
  /** 本页已经用过的文字（各栏按行 / 竖线拆开），换句时不重复 */
  function usedTexts(p) {
    const out = new Set();
    for (const [k, v] of Object.entries((p && p.props) || {})) {
      if (k === "note" || v == null || typeof v === "object") continue;
      for (const part of String(v).split(/[\n|｜]/)) if (part.trim()) out.add(part.trim());
    }
    return out;
  }
  /** 本页正文里一句不含数字、本页没用过的短分句（截到约 max 视觉宽），给剥空了的标量栏顶上 */
  function spareClause(info, used, max) {
    const seen = [...(used || [])].map(plainOf).filter(Boolean);
    const fresh = (t) => { const q = plainOf(t); return !seen.some((u) => u.includes(q) || (vwOf(u) >= 5 && q.includes(u))); };
    const cands = [];
    for (const s of bodySentences(info)) {
      for (const c of String(s).replace(/[。！？!?；;]+$/, "").split(/[，,、：:；;]/)) {
        const t = tidy(c);
        if (t && !/\d/.test(t) && unitsOf(t) >= 3 && fresh(t)) cands.push(t);
      }
    }
    const pick = cands.find((t) => vwOf(t) <= max) || cands[0];
    return pick ? clipW(pick, max) : "";
  }
  /** 标量栏（左右面板的名称 / 说明、label）（第 4 轮·保守）：剥完数字读得通才剥——至少 3 个汉字或拉丁词、不残缺、
   *  不和同页另一栏撞成一样、不让对照变成一边有数一边没数；否则原样保留。不再拿正文短句（比如免责声明）顶替，也不填「要点」。返回是否改动 */
  function fixScalar(p, k, keys, act) {
    const before = String(p.props[k] == null ? "" : p.props[k]);
    if (!numHits(before).some((h) => keys.has(h.key) && dedupable(before, h))) return false;
    const after = stripNums(before, keys);
    const twin = { leftNote: "rightNote", rightNote: "leftNote", leftTitle: "rightTitle", rightTitle: "leftTitle" }[k];
    const other = twin ? String(p.props[twin] == null ? "" : p.props[twin]) : "";
    const otherAfter = twin ? stripNums(other, keys) : "";
    const clash = !!twin && !!plainOf(after) && (plainOf(after) === plainOf(other) || plainOf(after) === plainOf(otherAfter));
    const dataLeft = (t) => numHits(t).some((h) => dedupable(t, h));
    const lopsided = !!twin && !dataLeft(after) && dataLeft(otherAfter);
    const reads = after !== before && partReads(after, 3);
    if (reads && !clash && !lopsided) {
      p.props[k] = after;
      act.push(`P${p.i + 1}.${k} 剥数字`);
      return true;
    }
    const why = !reads ? "剥完读不通" : clash ? "剥完两栏一样" : "剥完对照只剩一边有数";
    act.push(`P${p.i + 1}.${k} 保留（${why}）`);
    return false;
  }

  /** 去掉 info 里所有数字（换模板用） */
  function plainInfo(info) {
    const i0 = info && typeof info === "object" ? info : {};
    const strip = (x) => String(x || "").split("\n").map((ln) => stripNums(ln, null)).join("\n");
    const body = strip(i0.body);
    return { ...i0, hook: strip(i0.hook), title: strip(i0.title), body, sentences: body.split(/[。！？!?；;\n]+/).map((x) => x.trim()).filter(Boolean) };
  }
  /** 列表删空了：对去掉数字的 info 重新选模板（不再用数据卡）并造参数；title、note 沿用原来的 */
  function swapPlain(p, templates, act) {
    const all = Array.isArray(templates) && templates.length ? templates : ui.templates;
    const info2 = plainInfo(p.info);
    let id = pickTemplate(info2);
    if (id === "illu-data") id = all.some((t) => t && t.id === "illu-experiment") ? "illu-experiment" : "illu-flow";
    const tpl = all.find((t) => t && t.id === id);
    if (!tpl || !Array.isArray(tpl.props)) return false;
    const old = p.props || {};
    const props = autoProps(tpl, info2, p.caption || "");
    if (old.title) props.title = old.title;
    if (old.note) props.note = old.note;
    act.push(`P${p.i + 1} 换模板 ${p.tpl.id}→${tpl.id}`);
    p.tpl = tpl;
    p.props = props;
    p.info = info2;
    return true;
  }
  /** 非归属页（第 4 轮·保守）：列表按规则删行 / 剥数字，标量剥得通才剥；删不动、剥不通的原样保留，不换模板 */
  function scrubPlan(p, keys, act) {
    for (const k of numKeysOf(p)) {
      if (LIST_MIN[k]) dropRows(p, k, keys, act);
      else fixScalar(p, k, keys, act);
    }
  }

  /** 数字在某页 props 里的上下文（所在那一栏 / 那一行），给搬进数据卡的那一行取标签和说明 */
  function contextOf(p, key) {
    for (const k of numKeysOf(p)) {
      const isList = !!LIST_MIN[k];
      for (const r of isList ? rowsOf(p.props[k]) : [String(p.props[k])]) {
        const parts = isList ? rowParts(r, k) : [r];
        const pi = parts.findIndex((x) => hasKey(x, key));
        if (pi < 0) continue;
        const h = numHits(parts[pi]).find((x) => x.key === key);
        const label = (k === "cards" && pi === 1 ? tidy(parts[0]) : "") || labelBefore(parts[pi], h ? h.index : 0) || tidy(stripNums(parts[pi], new Set([key])));
        const desc = parts.filter((x, j) => j !== pi && !(k === "cards" && j === 0)).map(tidy).find((x) => x && !numHits(x).length) || "";
        return { label, desc };
      }
    }
    return null;
  }
  /** 数字搬进数据卡页：按问题 3 的规则造一行（标签、说明先从正文取，正文里没有就从别页那一栏取） */
  function injectRow(p, o, list) {
    const keep = rowsOf(p.props.cards).filter(cardValued);
    if (keep.length >= 3) return false;
    const pages = [p].concat(o.pages.map((i) => list[i]));
    const home = pages.find((q) => q && q.info && bodySentences(q.info).some((s) => hasKey(s, o.key)));
    let label = home ? labelFromBody(o.key, home.info) : "";
    let desc = home ? captionOr(o.key, home.info, 14) : "";
    if (!label || !desc) {
      for (const i of o.pages) {
        const ctx = list[i] && contextOf(list[i], o.key);
        if (!ctx) continue;
        label = label || ctx.label;
        desc = desc || ctx.desc;
        break;
      }
    }
    if (!label || vwOf(label) > 8) label = "关键数据";
    keep.push(`${label}|${o.disp}|${clipW(desc, 14)}`);
    p.props.cards = keep.join("\n");
    return true;
  }
  /** 一轮去重（第 4 轮·保守）：统计 → 定归属 → 非归属页改写；返回处理的重复数字。
   *  归属优先级：固定页（改不了）→ 数字写在左右面板等标量栏里的页（对照页，剥了最伤）→ 数据卡里有它的页 → 第一个出现它的页。
   *  不再把数字搬进别页的数据卡（搬进去的卡，标签会和已有的撞） */
  function dedupePass(list, act) {
    const live = (p) => !!(p && p.props && typeof p.props === "object" && p.tpl);
    const occ = new Map();
    list.forEach((p, i) => {
      if (!live(p)) return;
      for (const k of numKeysOf(p)) for (const h of numHits(p.props[k]).filter((x) => dedupable(p.props[k], x))) {
        let o = occ.get(h.key);
        if (!o) occ.set(h.key, (o = { key: h.key, disp: h.disp, pages: [], panel: [] }));
        if (!o.pages.includes(i)) o.pages.push(i);
        if (!LIST_MIN[k] && !o.panel.includes(i)) o.panel.push(i);
      }
    });
    const dups = [...occ.values()].filter((o) => o.pages.length >= 2);
    for (const o of dups) {
      const fixedPage = o.pages.find((i) => list[i].fixed);
      const cardPage = o.pages.find((i) => list[i].tpl.id === "illu-data" && rowsOf(list[i].props.cards).some((r) => hasKey(r, o.key)));
      o.owner = [fixedPage, o.panel[0], cardPage, o.pages[0]].find((x) => x != null);
    }
    list.forEach((p, i) => {
      if (!live(p) || p.fixed) return;
      const keys = new Set(dups.filter((o) => o.owner !== i && o.pages.includes(i)).map((o) => o.key));
      if (keys.size) scrubPlan(p, keys, act);
    });
    return dups;
  }

  /** 渲染前兜底（第 4 轮·保守）：同一个数字尽量只留一页（plans: [{ tpl, props, info }]，原地改 props，不换模板），控制台打一行摘要。
   *  删不动、剥不通的重复原样保留并写进摘要（「保留」），交给文案阶段的检查去改；templates 参数只为兼容旧调用 */
  function dedupeNumbers(plans, templates) {
    const list = Array.isArray(plans) ? plans : [];
    list.forEach((p, i) => { if (p && typeof p === "object") p.i = i; });
    const act = [];
    const seen = dedupePass(list, act).map((o) => ({ num: o.disp, pages: o.pages.map((i) => i + 1).sort((a, b) => a - b), owner: o.owner + 1 }));
    console.info(`[raibbit-anim] 跨页数字去重：${seen.length ? seen.map((d) => `${d.num}（P${d.pages.join("/P")}）→ 留 P${d.owner}`).join("；") : "没有重复数字"}${act.length ? "｜" + act.join("；") : ""}`);
    return { dups: seen, actions: act };
  }

  /** 自动渲染一幕：复用 suggest/plan/attach 的同一条链路，对齐手动面板的行为（拆成「定参数」「出片」两步，行为不变） */
  async function autoOne(slideId, templateId, props, onProgress) {
    return autoRender(await autoPrep(slideId, templateId, props), onProgress);
  }

  /** autoOne 第一步：找幕、找模板、定参数（没给就按本幕文案预填），检查必填项 */
  async function autoPrep(slideId, templateId, props) {
    const st = SB().getState();
    const idx = st.slides.findIndex((s) => s.id === slideId);
    if (idx < 0) throw new Error("目标幕已被替换");
    const sl = st.slides[idx];
    let tplList = ui.templates;
    if (!tplList.length) { await ensureReady(); tplList = ui.templates; }
    const tpl = tplList.find((t) => t.id === templateId);
    if (!tpl) throw new Error(`模板不存在：${templateId}`);
    const values = props || suggest(tpl, readSlide(sl));
    const missing = missingOf(tpl, values);
    if (missing.length) throw new Error(`自动参数不足：${missing.join("；")}`);
    return { idx, sl, slideId, tpl, values };
  }

  /** autoOne 第二步：按本幕时长 / 视窗出片，挂回本幕 */
  async function autoRender(prep, onProgress) {
    const { idx, sl, slideId, tpl, values } = prep;
    const planOut = plan(sl);
    const record = { template: tpl.id, templateName: tpl.name, props: values, ...planOut };
    if (onProgress) onProgress("render");
    const r = await api("/api/anim/render", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...record, name: `P${idx + 1} ${tpl.name}.mp4` })
    });
    await attach(r, slideId, record);
    return { idx, assetId: r.asset.id, template: tpl.id, check: r.check };
  }

  /** 自动出片第一步：只定这一幕用哪个模板、什么参数（不渲染），返回 { s, info, tpl, props } */
  async function planAuto(s) {
    const st = SB().getState();
    const sl = st.slides.find((x) => x.id === s.slideId) || st.slides[s.idx];
    const info = readInfo(sl);
    // 模型给的 card 优先（结构化、短词+数字）；串题（照抄了旧题材示例）或没有才退回从正文抽取
    let card = s.card && typeof s.card === "object" ? s.card : null;
    if (card && cardOffTopic(card, info)) {
      card = null;   // card 内容和本次文案无关，弃用，改从本幕正文抽取，保证动画与文案同源
    }
    const cardTplId = card ? (CARD_TYPE_MAP[card.type] || null) : null;
    const tplId = s.template || cardTplId || pickTemplate(info);
    let tpl = ui.templates.find((t) => t.id === tplId);
    if (!tpl) { await ensureReady(); tpl = ui.templates.find((t) => t.id === tplId); }
    if (!tpl) tpl = ui.templates.find((t) => t.id === "dash-metric") || ui.templates[0];
    if (!tpl) throw new Error("没有可用的动画模板");
    const props = s.props || (card ? propsFromCard(tpl, card, info) : autoProps(tpl, info, s.caption));
    return { s, info, tpl, props, caption: s.caption || "", fixed: !!s.props };
  }

  /** 一键出片用：先给所有幕定好模板和参数，跨页去重（同一个数字只留一页），再逐幕渲染；串行（服务端本来就串行排队） */
  async function autoGenerateAll(slides, onProgress, signal) {
    const out = [];
    const total = slides.length;
    const plans = [];
    for (let i = 0; i < total; i++) {
      if (signal && signal.aborted) throw new DOMException("已取消", "AbortError");
      plans.push(await planAuto(slides[i]));
    }
    try { dedupeNumbers(plans, ui.templates); } catch (e) { console.warn("[raibbit-anim] 跨页数字去重失败，按原参数出片", e); }
    for (let i = 0; i < total; i++) {
      if (signal && signal.aborted) throw new DOMException("已取消", "AbortError");
      const { s, tpl, props } = plans[i];
      try {
        const r = await autoOne(s.slideId, tpl.id, props, (phase) => {
          if (onProgress) onProgress(i, total, `${s.name || "P" + (i + 1)} · ${tpl.name} · ${phase === "render" ? "渲染中" : "处理中"}`, "run");
        });
        out.push({ ...r, ok: true });
        if (onProgress) onProgress(i + 1, total, `${s.name || "P" + (i + 1)} · 完成`, "ok");
      } catch (e) {
        out.push({ idx: s.idx, ok: false, error: e.message || String(e) });
        if (onProgress) onProgress(i + 1, total, `${s.name || "P" + (i + 1)} · 失败：${e.message || e}`, "err");
      }
    }
    return out;
  }

  const curTpl = () => ui.templates.find((t) => t.id === ui.tplId) || null;

  /** 必填项：required 的必须有值；同组 either 的至少一个有值。和服务端同一套规则 */
  function missingOf(tpl, values) {
    const empty = (v) => v == null || String(v).trim() === "";
    const missing = [];
    const groups = new Map();
    for (const p of tpl.props) {
      if (p.required && empty(values[p.key])) missing.push(p.label || p.key);
      if (!p.either) continue;
      if (!groups.has(p.either)) groups.set(p.either, { labels: [], hit: false });
      const g = groups.get(p.either);
      g.labels.push(p.label || p.key);
      if (!empty(values[p.key])) g.hit = true;
    }
    for (const g of groups.values()) if (!g.hit) missing.push(`「${g.labels.join("」「")}」至少填一个`);
    return missing;
  }

  /* ------------------------------------------------------------------ 界面 */
  function setOpen(open) {
    ui.open = open;
    const body = $("raBody");
    if (body) body.hidden = !open;
    $("raBox").classList.toggle("is-open", open);
    $("raToggle").setAttribute("aria-expanded", open ? "true" : "false");
    try { localStorage.setItem(LS_OPEN, open ? "1" : "0"); } catch (e) { /* 隐私模式下写不了，不影响使用 */ }
    if (open) ensureReady();
  }

  /** 拉模板清单（缩略图是服务端渲好的，第一次展开才下）。没连上 / 没引擎时下次展开会再试一次 */
  async function ensureReady() {
    if (ui.templates.length && ui.engine && ui.engine.found) return;
    try {
      const [a, b] = await Promise.all([api("/api/anim/status"), api("/api/anim/templates")]);
      ui.engine = a.raea;
      ui.templates = b.items || [];
    } catch (e) {
      // 连不上本地服务（正在重启 / 没起来）和「没装 raea」是两回事，分开说
      ui.engine = { found: false, error: e.message, offline: isOffline(e) };
    }
    retarget(SB().getState().activeSlideIdx);
  }

  /** fetch 本身失败（不是服务端返回的错误）：多半是本地服务正在重启 */
  const isOffline = (e) => !!e && e.name === "TypeError" && /fetch|network/i.test(String(e.message));
  const OFFLINE_MSG = "连不上本地服务（它可能正在重启）。稍等片刻再试一次。";

  function retarget(idx) {
    const sl = SB().getState().slides[idx];
    ui.slideIdx = idx;
    ui.slideId = sl ? sl.id : null;
    const rec = animOf(sl);
    if (!ui.templates.some((t) => t.id === ui.tplId)) ui.tplId = ui.templates.length ? ui.templates[0].id : "";
    if (rec && rec.template === ui.tplId) {
      // 这一幕就是这个模板生成的：把当时的参数原样填回来，方便微调后重出
      ui.values = {};
      for (const p of (curTpl() || { props: [] }).props) ui.values[p.key] = rec.props && rec.props[p.key] != null ? String(rec.props[p.key]) : "";
    } else {
      const tpl = curTpl();
      ui.values = tpl && sl ? suggest(tpl, readSlide(sl)) : {};
    }
    renderAll();
  }

  function renderGallery() {
    const box = $("raTemplates");
    if (!ui.engine || !ui.engine.found) {
      box.innerHTML = ui.engine && ui.engine.offline
        ? `<div class="ra-empty">${OFFLINE_MSG}<br><button type="button" class="ra-link" data-raretry="1">重试</button></div>`
        : `<div class="ra-empty">没找到 raea 渲染引擎，代码动画暂时用不了。<br>${esc(ui.engine ? ui.engine.error : "")}</div>`;
      return;
    }
    if (!ui.templates.length) {
      box.innerHTML = '<div class="ra-empty">还没有可用的动画模板。</div>';
      return;
    }
    box.innerHTML = ui.templates.map((t) => `
      <button type="button" class="ra-tpl${t.id === ui.tplId ? " is-on" : ""}" data-ratpl="${esc(t.id)}" title="${esc(t.desc)}">
        <span class="ra-tpl-pic"><img class="ra-tpl-img" src="${esc(t.preview)}" alt="" loading="lazy" /></span>
        <span class="ra-tpl-name">${esc(t.name)}</span>
      </button>`).join("");
  }

  function renderForm() {
    const tpl = curTpl();
    const box = $("raProps");
    if (!tpl) { box.innerHTML = ""; return; }
    const miss = missingOf(tpl, ui.values);
    box.innerHTML = tpl.props.map((p) => {
      const val = ui.values[p.key] == null ? "" : String(ui.values[p.key]);
      const limit = p.maxLen ? ` maxlength="${p.maxLen}"` : "";
      const key = `data-raprop="${esc(p.key)}"`;
      let ctl;
      if (p.type === "select") {
        ctl = `<select class="sel ra-inp" ${key}>${p.options.map(([v, l]) => `<option value="${esc(v)}"${String(v) === val ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
      } else if (p.type === "textarea") {
        ctl = `<textarea class="ta ra-inp" rows="4" ${key} placeholder="${esc(p.placeholder)}"${limit}>${esc(val)}</textarea>`;
      } else {
        ctl = `<input class="inp ra-inp" type="text" inputmode="${p.type === "number" ? "decimal" : "text"}" ${key} value="${esc(val)}" placeholder="${esc(p.placeholder)}"${limit} />`;
      }
      const cls = [p.type === "textarea" ? "ra-wide" : "", p.required || p.either ? "is-opt" : "", miss.includes(p.label || p.key) ? "is-miss" : ""].filter(Boolean).join(" ");
      return `<label class="ra-field${cls ? ` ${cls}` : ""}"><span class="ra-lbl">${esc(p.label)}</span>${ctl}</label>`;
    }).join("");
    $("raDesc").textContent = tpl.desc;
  }

  function renderMeta() {
    const tpl = curTpl();
    const sl = SB().getState().slides[ui.slideIdx];
    if (!tpl || !sl) { $("raMeta").textContent = ""; return; }
    const p = plan(sl);
    // 实测：引擎每次启动约 15 秒，之后每帧约 12 毫秒（1080×666）
    const secs = Math.round(15 + p.seconds * 30 * 0.012);
    $("raMeta").textContent = `放入 P${ui.slideIdx + 1} · ${p.width}×${p.height} · 本幕 ${Number(sl.dur).toFixed(1)} 秒 · 约 ${secs} 秒生成`;
  }

  function renderControls() {
    const ok = ui.engine && ui.engine.found && ui.templates.length > 0;
    $("raRender").disabled = ui.busy || !ok;
    $("raRender").textContent = ui.busy ? "生成中…" : "生成并放入本幕";
    $("raCancel").hidden = !ui.busy;
    $("raSample").disabled = ui.busy;
    $("raBar").hidden = !ui.busy;
    $("raTemplates").classList.toggle("is-locked", ui.busy);
    $("raProps").classList.toggle("is-locked", ui.busy);
  }

  function refreshHeader() {
    const st = SB().getState();
    const el = $("raHeadState");
    el.className = "ra-head-state";
    if (ui.busy) { el.textContent = "渲染中…"; return; }
    const rec = animOf(st.slides[st.activeSlideIdx]);
    if (!rec) { el.textContent = ""; return; }
    el.textContent = `已生成 · ${rec.templateName || "代码动画"}`;
    if (isStale(rec, st.slides[st.activeSlideIdx])) {
      el.textContent += " · 建议重新生成";
      el.classList.add("is-stale");
    }
  }

  function renderAll() {
    renderGallery();
    renderForm();
    renderMeta();
    renderControls();
    refreshHeader();
    showMsg(null);
  }

  function showMsg(msg, kind) {
    const el = $("raMsg");
    if (!msg) { el.hidden = true; el.textContent = ""; el.className = "ra-msg"; return; }
    el.hidden = false;
    el.className = `ra-msg is-${kind || "info"}`;
    el.textContent = msg;
  }

  /* ------------------------------------------------------------------ 生成 */
  function selectTemplate(id) {
    if (ui.busy || !ui.templates.some((t) => t.id === id) || id === ui.tplId) return;
    ui.tplId = id;
    const sl = SB().getState().slides[ui.slideIdx];
    const rec = animOf(sl);
    // 换模板：这一幕恰好是这个模板生成的就沿用当时的参数，否则按本幕文案重新预填
    const vals = rec && rec.template === id ? rec.props : suggest(curTpl(), readSlide(sl));
    ui.values = Object.fromEntries(Object.entries(vals || {}).map(([k, val]) => [k, val == null ? "" : String(val)]));
    renderAll();
  }

  async function run() {
    if (ui.busy) return;
    const tpl = curTpl();
    const st = SB().getState();
    const sl = st.slides[ui.slideIdx];
    if (!tpl || !sl) return;
    const miss = missingOf(tpl, ui.values);
    if (miss.length) {
      renderForm();
      showMsg(`还没填：${miss.join("；")}`, "warn");
      const first = $("raProps").querySelector(".is-miss .ra-inp");
      if (first) first.focus();
      return;
    }
    const props = {};
    for (const p of tpl.props) props[p.key] = ui.values[p.key] == null ? "" : ui.values[p.key];
    const p = plan(sl);
    const record = { template: tpl.id, templateName: tpl.name, props, seconds: p.seconds, width: p.width, height: p.height };
    const slideId = sl.id;
    const idx = ui.slideIdx;

    ui.busy = true;
    ui.ac = new AbortController();
    ui.t0 = performance.now();
    renderControls();
    refreshHeader();
    showMsg(null);
    ui.timer = setInterval(() => { $("raMeta").textContent = `正在渲染 P${idx + 1} · 已用 ${((performance.now() - ui.t0) / 1000).toFixed(1)} 秒（引擎一次只渲一个，排在别的任务后面会久一点）`; }, 250);

    try {
      const r = await api("/api/anim/render", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...record, name: `P${idx + 1} ${tpl.name}.mp4` }),
        signal: ui.ac.signal
      });
      await attach(r, slideId, record);
    } catch (e) {
      if (e.name === "AbortError") showMsg("已取消。", "info");
      else showMsg(isOffline(e) ? OFFLINE_MSG : e.message + (e.missing && e.missing.length ? `（${e.missing.join("；")}）` : ""), "err");
    } finally {
      clearInterval(ui.timer);
      ui.timer = null;
      ui.busy = false;
      ui.ac = null;
      renderMeta();
      renderControls();
      refreshHeader();
    }
  }

  /** 渲染结果挂回发起生成的那一幕（按幕的 id 找：渲染这十几秒里队列可能被增删或重排） */
  async function attach(r, slideId, record) {
    const st = SB().getState();
    let idx = st.slides.findIndex((s) => s.id === slideId);
    if (idx < 0) idx = ui.slideIdx;
    const sl = st.slides[idx];
    if (!sl || (slideId != null && sl.id !== slideId)) throw new Error("这一幕在渲染期间被删掉了，生成的动画已存进素材库（轮播素材）");
    const { file } = await fileFromAsset(r.asset.id);
    if (SB().getState().slides[idx] !== sl) throw new Error("素材下载期间分镜已替换");
    const c = r.check || {};
    sl.raea = { ...record, assetId: r.asset.id, assetName: r.asset.name, check: { passed: c.passed !== false, errors: c.errors || 0, warns: c.warns || 0 }, findings: (c.findings || []).slice(0, 6) };
    SB().loadAssetFile("slide", file, { idx, autoSeek: false });
    sl.assetId = r.asset.id;
    sl.fit = "cover";
    // 视频要等浏览器解出首帧才算挂好；挂好后把播放头挪到这一幕，结果立刻看得到
    await new Promise((resolve, reject) => {
      const t0 = performance.now();
      const tick = () => {
        const s = SB().getState().slides[idx];
        const ready = s && s.srcName === r.asset.name && s.videoEl && s.videoEl.readyState >= 2;
        if (!s || s.id !== sl.id || s.assetId !== r.asset.id) return reject(new Error("分镜或素材已变更"));
        if (ready) return resolve();
        if (performance.now() - t0 > 5000) return reject(new Error("首帧解码超时，素材已入库，请重新挂载"));
        setTimeout(tick, 120);
      };
      tick();
    });
    SB().showSlide(idx, 0.8);
    SB().sync();
    if (window.RaibbitAssets && window.RaibbitAssets.saveProject) window.RaibbitAssets.saveProject(true);

    const secs = ((performance.now() - ui.t0) / 1000).toFixed(1);
    let msg = `已放入 P${idx + 1}：${r.asset.name}（${secs} 秒`;
    if (c.findings && c.findings.length) {
      const worst = c.findings.some((f) => f.level === "error") ? "error" : c.findings.some((f) => f.level === "warn") ? "warn" : "note";
      msg += `，引擎质检 ${worst === "error" ? "有错误提示" : worst === "warn" ? "有提醒" : "通过"}）：${c.findings.slice(0, 2).map((f) => f.says).join("；")}`;
      showMsg(msg, worst === "error" ? "warn" : worst === "warn" ? "warn" : "ok");
    } else {
      msg += "，质检通过）";
      showMsg(msg, "ok");
    }
    toast(`P${idx + 1} 已放入代码动画「${r.asset.name}」`, "ok");
  }

  /* ------------------------------------------------------------------ 绑定 */
  function bind() {
    $("raToggle").addEventListener("click", () => setOpen(!ui.open));
    $("raTemplates").addEventListener("click", (e) => {
      // 连不上服务时的「重试」
      if (e.target.closest("[data-raretry]")) {
        $("raTemplates").innerHTML = '<div class="ra-empty">正在读取模板…</div>';
        ensureReady();
        return;
      }
      const b = e.target.closest("[data-ratpl]");
      if (b) selectTemplate(b.dataset.ratpl);
    });
    // 缩略图加载失败（引擎刚装好、还没预热完等）：占位块顶上，不影响选用
    $("raTemplates").addEventListener("error", (e) => { if (e.target.classList.contains("ra-tpl-img")) e.target.classList.add("is-broken"); }, true);
    $("raProps").addEventListener("input", (e) => {
      const el = e.target.closest("[data-raprop]");
      if (!el) return;
      ui.values[el.dataset.raprop] = el.value;
      el.closest(".ra-field")?.classList.remove("is-miss");
    });
    $("raSample").addEventListener("click", () => {
      const tpl = curTpl();
      if (!tpl || !tpl.sample) return;
      ui.values = Object.fromEntries(tpl.props.map((p) => [p.key, tpl.sample[p.key] == null ? "" : String(tpl.sample[p.key])]));
      renderForm();
      showMsg(null);
    });
    $("raRender").addEventListener("click", run);
    $("raCancel").addEventListener("click", () => { if (ui.ac) ui.ac.abort(); });
  }

  /** 工坊每次重排右侧面板都会通知一声：换了幕（或整套分幕被换掉）就重新预填，没换只刷新状态和出片参数 */
  function onStudioSlide(e) {
    if (!ui.open) { refreshHeader(); return; }
    const d = (e && e.detail) || {};
    const st = SB().getState();
    const idx = Number.isInteger(d.idx) ? d.idx : st.activeSlideIdx;
    if (ui.busy) { refreshHeader(); return; }
    if (idx !== ui.slideIdx || (d.slideId != null && d.slideId !== ui.slideId)) {
      // 这段是工坊重排面板的途中被调到的，等它排完再改自己的表单
      setTimeout(() => {
        const s = SB().getState();
        if (!ui.busy && s.activeSlideIdx === idx) retarget(idx);
      }, 0);
    } else {
      renderMeta();
      refreshHeader();
    }
  }

  function boot() {
    if (!$("raBox") || !SB()) return;
    // 导出规格对齐参考片：工程恢复是异步的，延迟压两次；用户之后手动改仍生效
    const fixExportSpec = () => {
      try {
        const s = SB().getState();
        s.exportFps = 60;
        s.exportBitrate = 12000000;
        s.exportFormat = "mp4";
        const badge = document.querySelector("#exportSpecBadge");
        if (badge) badge.textContent = "MP4 · 60fps · 12Mbps";
      } catch (e) { /* 状态还没就绪就算了，otRun 里还会再设一次 */ }
    };
    setTimeout(fixExportSpec, 1200);
    setTimeout(fixExportSpec, 4000);
    // 素材库「应用」一段代码动画时用：把渲染时存下的模板和参数还原成生成记录
    window.RaibbitAnim = {
      fromAsset(asset) {
        const a = asset && asset.meta && asset.meta.anim;
        if (!a || !a.template) return null;
        return {
          template: a.template, templateName: a.templateName || "代码动画", props: a.props || {},
          seconds: a.seconds, width: a.width, height: a.height,
          assetId: asset.id, assetName: asset.name, check: a.check || null, findings: []
        };
      },
      /** 一键出片 / 审核台用：自动为指定幕生成深色仪表盘动画 */
      autoGenerateAll,
      autoOne,
      pickTemplate,
      autoProps,
      dedupeNumbers,
      ready: () => ensureReady(),
      // 纯函数出口：tools/test-r3.mjs 用 vm 跑本文件时取（不依赖浏览器）
      __test: { vwOf, clipW, kitStrSafe, numHits, fixCards, finishProps, propsFromCard, autoProps, pickTemplate, dedupeNumbers, readSlide, stripNums, dedupable, captionFor }
    };
    bind();
    document.addEventListener("studio:slide", onStudioSlide);
    let open = false;
    try { open = localStorage.getItem(LS_OPEN) === "1"; } catch (e) { /* 读不到就默认收起 */ }
    if (open) setOpen(true);
    else refreshHeader();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
