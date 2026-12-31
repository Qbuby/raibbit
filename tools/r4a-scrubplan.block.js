  /** 非归属页（第 4 轮·保守）：列表按规则删行 / 剥数字，标量剥得通才剥；删不动、剥不通的原样保留，不换模板 */
  function scrubPlan(p, keys, act) {
    for (const k of numKeysOf(p)) {
      if (LIST_MIN[k]) dropRows(p, k, keys, act);
      else fixScalar(p, k, keys, act);
    }
  }

