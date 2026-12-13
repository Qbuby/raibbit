// 任务（= 爆料）存储：index.json + 串行写链（照 assets.mjs 的范式）。
// 门禁的关键在 list(full)：非成员时服务端就不返回摘要，而不是让前端藏。
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";

export const TASK_STATUS = ["open", "claimed", "submitted", "approved", "rejected"];

const fail = (status, message, extra) => Object.assign(new Error(message), { status, ...(extra || {}) });
const newId = () => "t_" + randomUUID().replace(/-/g, "").slice(0, 20);
const nowIso = () => new Date().toISOString();

export function createTaskStore(dataDir) {
  const dir = join(dataDir, "tasks");
  const indexPath = join(dir, "index.json");
  let index = null;
  let chain = Promise.resolve();

  async function ensure() {
    if (index) return index;
    await mkdir(dir, { recursive: true });
    try {
      const parsed = JSON.parse(await readFile(indexPath, "utf8"));
      index = Array.isArray(parsed) ? parsed : [];
    } catch (e) { index = []; }
    return index;
  }

  async function persist() {
    const tmp = indexPath + ".tmp";
    await writeFile(tmp, JSON.stringify(index, null, 2), "utf8");
    await rename(tmp, indexPath);
  }

  function serial(fn) {
    const next = chain.then(fn, fn);
    chain = next.catch(() => {});
    return next;
  }

  /** full=false：服务端就不下发摘要（门禁真正生效的地方） */
  function view(t, full) {
    const base = {
      id: t.id, title: t.title, sourceName: t.sourceName || "", date: t.date || "", url: t.url || "",
      tier: t.tier || "", score: t.score || 0, status: t.status, reward: t.reward,
      claimedBy: t.claimedBy || null, claimedAt: t.claimedAt || null,
      projectId: t.projectId || null, submittedAt: t.submittedAt || null,
      reviewedAt: t.reviewedAt || null, reviewNote: t.reviewNote || "", createdAt: t.createdAt,
      locked: !full
    };
    if (full) {
      base.summary = t.summary || "";
      base.contrastLine = t.contrastLine || "";
      base.memeHook = t.memeHook || "";
      base.aiReason = t.aiReason || "";
      base.hints = t.hints || "";
    }
    return base;
  }

  return {
    dir,

    async list(full) {
      await ensure();
      return [...index].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).map((t) => view(t, full));
    },

    async get(id, full) {
      await ensure();
      const t = index.find((x) => x.id === id);
      return t ? view(t, full) : null;
    },

    async create(input) {
      await ensure();
      const title = String(input.title || "").trim();
      if (!title) throw fail(400, "任务必须有标题");
      return serial(async () => {
        const t = {
          id: newId(), title,
          summary: String(input.summary || "").trim(),
          sourceName: String(input.sourceName || "").trim(),
          date: String(input.date || "").trim(),
          url: String(input.url || "").trim(),
          tier: String(input.tier || "").trim(),
          score: Number(input.score) || 0,
          contrastLine: String(input.contrastLine || "").trim(),
          memeHook: String(input.memeHook || "").trim(),
          aiReason: String(input.aiReason || "").trim(),
          hints: String(input.hints || "").trim(),
          status: "open", reward: Number(input.reward) || 0,
          claimedBy: null, claimedAt: null, projectId: null, submittedAt: null,
          reviewedAt: null, reviewNote: "", createdAt: nowIso()
        };
        index.push(t);
        await persist();
        return view(t, true);
      });
    },

    /** 独占认领：串行执行，第二个认领同一任务的人拿到 409 */
    async claim(taskId, userId) {
      await ensure();
      return serial(async () => {
        const t = index.find((x) => x.id === taskId);
        if (!t) throw fail(404, "任务不存在");
        if (t.status !== "open") throw fail(409, "这个任务已被别人认领", { code: "already-claimed", status: t.status });
        t.status = "claimed";
        t.claimedBy = userId;
        t.claimedAt = nowIso();
        await persist();
        return view(t, true);
      });
    },

    async submit(taskId, userId, projectId) {
      await ensure();
      return serial(async () => {
        const t = index.find((x) => x.id === taskId);
        if (!t) throw fail(404, "任务不存在");
        if (t.claimedBy !== userId) throw fail(403, "这不是你认领的任务", { code: "not-owner" });
        if (t.status !== "claimed") throw fail(409, `任务当前是「${t.status}」，不能提交`, { code: "bad-status" });
        t.status = "submitted";
        t.projectId = projectId || t.projectId || null;
        t.submittedAt = nowIso();
        await persist();
        return view(t, true);
      });
    },

    /** 管理员审核：approve / reject；奖励数额由调用方决定（通过时发积分） */
    async review(taskId, { approve, note, reward }) {
      await ensure();
      return serial(async () => {
        const t = index.find((x) => x.id === taskId);
        if (!t) throw fail(404, "任务不存在");
        if (t.status !== "submitted") throw fail(409, `任务当前是「${t.status}」，只有已提交的能审`, { code: "bad-status" });
        t.status = approve ? "approved" : "rejected";
        t.reviewNote = String(note || "");
        t.reviewedAt = nowIso();
        if (approve && Number(reward) > 0) t.reward = Number(reward);
        await persist();
        return view(t, true);
      });
    },

    /** 认领人放弃：任务回到待认领 */
    async release(taskId, userId) {
      await ensure();
      return serial(async () => {
        const t = index.find((x) => x.id === taskId);
        if (!t) throw fail(404, "任务不存在");
        if (t.claimedBy !== userId) throw fail(403, "这不是你认领的任务", { code: "not-owner" });
        if (t.status !== "claimed") throw fail(409, "只有认领中的任务能放弃", { code: "bad-status" });
        t.status = "open";
        t.claimedBy = null;
        t.claimedAt = null;
        await persist();
        return view(t, true);
      });
    }
  };
}
