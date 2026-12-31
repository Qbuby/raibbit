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

