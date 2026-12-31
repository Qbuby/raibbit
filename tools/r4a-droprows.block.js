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

