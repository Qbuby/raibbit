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

