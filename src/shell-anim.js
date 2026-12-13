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

  /** 模型给的 card.type → 模板 id */
  const CARD_TYPE_MAP = {
    metric: "dash-metric", compare: "dash-compare", flow: "dash-flow",
    table: "dash-table", chart: "dash-chart"
  };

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
    if (tpl.id === "dash-metric") {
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
    return v;
  }
  /** 按文案特征挑深色仪表盘模板：对照 / 流程 / 图表 / 数据卡 / 表格 */
  function pickTemplate(info) {
    const text = `${info.title || ""} ${info.body || ""}`;
    const has = (re) => re.test(text);
    // 只能从文案里抽到 ≥2 个真实步骤才配流程卡；单独一个「阶段」字样（如「现阶段」）不算
    const stageHits = (text.match(/(?:起步|阶段[一二三四1-4]|第一步|第二步|第三步|先[^\n，。]{1,12}再|然后|最终|路径|→)/g) || []).length;
    // 开放式收尾（「是 A 还是 B」「你怎么看」）用对照卡呈现两个选项，不要硬塞流程
    if (has(/(是.{1,20}还是|还是.{1,20}\？|\?\s*$|A\s*\/\s*B|二选一|你怎么看|前景如何)/)) return "dash-compare";
    if (has(/(对照|vs|VS|相比| versus|有创|无创|之前|之后|实验组|对照组|两类|两种)/)) return "dash-compare";
    if (stageHits >= 2 && has(/(步骤|流程|阶段|先.{0,8}再|然后|最终|起步|验证|推广|路径|→)/)) return "dash-flow";
    if (has(/(曲线|趋势|波形|EEG|脑电|网络|拓扑|折线|上升|下降|增长|图\d)/i)) return "dash-chart";
    if (has(/(表|清单|项|例|受试|样本|入组|随访|参数|指标)/) && (info.sentences || []).length >= 2) return "dash-table";
    if (pickNumber(info.hook) || pickNumber(info.body)) return "dash-metric";
    return "dash-table";
  }

  /** 给自动模板造 props；只用文案里抽得出来的信息，不编造数据 */
  function autoProps(tpl, info, caption) {
    const v = {};
    for (const p of tpl.props) v[p.key] = p.default == null ? "" : String(p.default);
    const set = (k, val) => { if (tpl.props.some((p) => p.key === k) && val != null && String(val).trim()) v[k] = val; };
    const num = pickNumber(info.hook) || pickNumber(info.body);
    // caption 是 LLM 的画面提示，里面常夹着「示意图」等描述；只取看起来像出处的短片段，当作卡片右上角的 note
    let src = kitStrSafe(caption, 30);
    const doc = String(caption || "").match(/(Nature|Science|Cell|NEJM|JAMA|柳叶刀|doi|DOI|arXiv|[A-Z][a-z]+,s*20dd)/i);
    if (doc) src = kitStrSafe(doc[0], 24);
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
    return v;
  }

  function kitStrSafe(s, max) { return String(s == null ? "" : s).replace(/[，。！？\n]+$/, "").trim().slice(0, max); }

  /** 自动渲染一幕：复用 suggest/plan/attach 的同一条链路，对齐手动面板的行为 */
  async function autoOne(slideId, templateId, props, onProgress) {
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

  /** 一键出片用：给所有幕自动生成深色仪表盘动画；串行（服务端本来就串行排队） */
  async function autoGenerateAll(slides, onProgress, signal) {
    const out = [];
    const total = slides.length;
    for (let i = 0; i < total; i++) {
      if (signal && signal.aborted) throw new DOMException("已取消", "AbortError");
      const s = slides[i];
      const st = SB().getState();
      const sl = st.slides.find((x) => x.id === s.slideId) || st.slides[s.idx];
      const info = readInfo(sl);
      // 模型给的 card 优先（结构化、短词+数字）；没有才退回从正文抽取
      const card = s.card && typeof s.card === "object" ? s.card : null;
      const cardTplId = card ? (CARD_TYPE_MAP[card.type] || null) : null;
      const tplId = s.template || cardTplId || pickTemplate(info);
      let tpl = ui.templates.find((t) => t.id === tplId);
      if (!tpl) { await ensureReady(); tpl = ui.templates.find((t) => t.id === tplId); }
      if (!tpl) tpl = ui.templates.find((t) => t.id === "dash-metric") || ui.templates[0];
      if (!tpl) throw new Error("没有可用的动画模板");
      const props = s.props || (card ? propsFromCard(tpl, card, info) : autoProps(tpl, info, s.caption));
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
    const c = r.check || {};
    sl.raea = { ...record, assetId: r.asset.id, assetName: r.asset.name, check: { passed: c.passed !== false, errors: c.errors || 0, warns: c.warns || 0 }, findings: (c.findings || []).slice(0, 6) };
    SB().loadAssetFile("slide", file, { idx, autoSeek: false });
    sl.assetId = r.asset.id;
    sl.fit = "cover";
    // 视频要等浏览器解出首帧才算挂好；挂好后把播放头挪到这一幕，结果立刻看得到
    await new Promise((resolve) => {
      const t0 = performance.now();
      const tick = () => {
        const s = SB().getState().slides[idx];
        const ready = s && s.srcName === r.asset.name && s.videoEl && s.videoEl.readyState >= 2;
        if (ready || performance.now() - t0 > 5000) return resolve();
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
      ready: () => ensureReady()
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
