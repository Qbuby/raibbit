// 视频权益存储：首条免费（含返修）→ 微信支付 ¥9.90 → 核款通过后 30 天内不限条数。
// 与开发包 src/video-access.mjs 同语义，但用 JSON 文件 + 串行写链替代 Node 24 的 node:sqlite（线上是 Node 22）。
// actor、作品归属和最终产物必须由受信任的服务端记录提供；用户自报、点击、计时、截图都不能授权。
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { dirname } from "node:path";

const CODE_STATUS = {
  LOGIN: 401, WORK_OWNER: 403, STALE_TRIAL: 409, NOT_TERMINAL: 409,
  ORDER_OWNER: 403, REVIEWER_ONLY: 403, ORDER: 404, ORDER_STATE: 409,
  RECEIPT_MISMATCH: 400, DUPLICATE_RECEIPT: 409
};
const MONTH_MS = 30 * 24 * 3600 * 1000;
function requireOK(ok, code) {
  if (!ok) throw Object.assign(new Error(code), { code, status: CODE_STATUS[code] || 400 });
}
const valid = (v) => typeof v === "string" && v.trim() === v && v.length >= 1 && v.length <= 140;

const instances = new Map(); // 同路径共享内存状态（模拟 SQLite 多连接；线上单实例）

export function openVideoAccess(path) {
  if (instances.has(path)) return instances.get(path);
  const isMemory = path === ":memory:";
  let state = { trials: {}, passes: {}, receipts: {}, history: [] };
  if (!isMemory) {
    try {
      const saved = JSON.parse(readFileSync(path, "utf8"));
      if (saved && typeof saved === "object") state = Object.assign(state, saved);
    } catch { /* 首次运行 */ }
  }
  const persist = () => {
    if (isMemory) return;
    mkdirSync(dirname(path), { recursive: true });
    const tmp = path + ".tmp";
    writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
    renameSync(tmp, path);
  };
  const run = (fn) => { const v = fn(); persist(); return v; };
  const audit = (uid, actor, action, ref) => state.history.push({ uid, actor, action, ref, at: Date.now() });
  const trial = (id) => state.trials[id];
  const pass = (id) => state.passes[id];
  const paid = (id) => {
    const p = pass(id);
    return p?.state === "paid" && (!p.paidAt || Date.now() - p.paidAt < MONTH_MS);
  };
  const uid = (a) => { requireOK(valid(a?.id), "LOGIN"); return a.id; };
  function owned(a, w) {
    const id = uid(a);
    requireOK(w?.ownerId === id && valid(w?.rootId), "WORK_OWNER");
    return id;
  }
  function info(a) {
    const id = uid(a), t = trial(id), p = pass(id);
    return {
      plan: paid(id) ? "unlimited" : "starter",
      trialRoot: t?.root || null,
      trialState: t?.state || "available",
      paidUntil: p?.paidAt && p.state === "paid" ? p.paidAt + MONTH_MS : null,
      order: p ? { code: p.code, amountFen: p.amount, state: p.state } : null
    };
  }
  const api = {
    info,
    reserve(a, w) {
      const id = owned(a, w);
      return run(() => {
        if (paid(id)) return { kind: "unlimited", rootId: w.rootId };
        const t = trial(id);
        if (t) {
          if (t.root !== w.rootId) return { kind: "payment_required", amountFen: 990, rootId: w.rootId };
          return { kind: t.state === "used" ? "revision" : "trial", ticket: t.ticket, rootId: w.rootId };
        }
        const token = randomBytes(16).toString("hex");
        state.trials[id] = { root: w.rootId, ticket: token, state: "reserved", updated: Date.now() };
        audit(id, id, "trial_reserved", w.rootId);
        return { kind: "trial", ticket: token, rootId: w.rootId };
      });
    },
    conclude(a, w, ticket, outcome) {
      const id = owned(a, w);
      return run(() => {
        const t = trial(id);
        requireOK(t && t.root === w.rootId && ticket === t.ticket, "STALE_TRIAL");
        if (t.state === "used") return info(a);
        if (outcome === "validated_video") {
          state.trials[id].state = "used";
          state.trials[id].updated = Date.now();
        } else {
          requireOK(["failed", "cancelled"].includes(outcome) && w.terminal === true && w.activeJobs === 0 && w.hasDeliverable === false, "NOT_TERMINAL");
          delete state.trials[id];
        }
        audit(id, "worker", outcome, w.rootId);
        return info(a);
      });
    },
    checkout(a) {
      const id = uid(a);
      return run(() => {
        if (!pass(id) || !paid(id)) {
          const code = "RB" + randomBytes(6).toString("hex").toUpperCase();
          state.passes[id] = { code, amount: 990, state: "open", receipt: null, reviewer: null, paidAt: null, updated: Date.now() };
          audit(id, id, "checkout", code);
        }
        return info(a);
      });
    },
    report(a, code) {
      const id = uid(a);
      return run(() => {
        const p = pass(id);
        requireOK(p && p.code === code, "ORDER_OWNER");
        if (["open", "more_info"].includes(p.state)) {
          state.passes[id].state = "review";
          state.passes[id].updated = Date.now();
          audit(id, id, "user_report", code);
        }
        return info(a);
      });
    },
    review(reviewer, { code, decision, amountFen, receipt, matchedCode }) {
      const staff = uid(reviewer);
      requireOK(reviewer.role === "admin" && reviewer.canReconcile === true, "REVIEWER_ONLY");
      requireOK(valid(code), "ORDER");
      return run(() => {
        const buyerId = Object.keys(state.passes).find((k) => state.passes[k].code === code);
        const p = buyerId ? state.passes[buyerId] : null;
        requireOK(p && buyerId !== staff, "ORDER");
        if (decision === "more_info") {
          requireOK(p.state === "review", "ORDER_STATE");
          p.state = "more_info"; p.updated = Date.now();
          audit(buyerId, staff, "more_info", code);
          return info({ id: buyerId });
        }
        requireOK(decision === "approve" && amountFen === 990 && matchedCode === p.code && valid(receipt), "RECEIPT_MISMATCH");
        if (p.state === "paid" && p.receipt === receipt) return info({ id: buyerId });
        requireOK(p.state === "review", "ORDER_STATE");
        requireOK(!state.receipts[receipt], "DUPLICATE_RECEIPT");
        p.state = "paid"; p.receipt = receipt; p.reviewer = staff; p.paidAt = Date.now(); p.updated = Date.now();
        state.receipts[receipt] = buyerId;
        audit(buyerId, staff, "paid", code);
        return info({ id: buyerId });
      });
    },
    orders(reviewer) {
      const staff = uid(reviewer);
      requireOK(reviewer.role === "admin" && reviewer.canReconcile === true, "REVIEWER_ONLY");
      return Object.entries(state.passes).map(([userId, p]) => ({
        uid: userId, code: p.code, amountFen: p.amount, state: p.state,
        receipt: p.receipt || null, reviewer: p.reviewer || null, updated: p.updated
      })).sort((a, b) => b.updated - a.updated);
    },
    history(userId) {
      return state.history.filter((e) => e.uid === userId || e.actor === userId);
    },
    close: () => instances.delete(path)
  };
  instances.set(path, api);
  return api;
}
