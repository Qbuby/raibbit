// 任务（= 爆料的一个解读角度）存储：index.json + 串行写链（照 assets.mjs 的范式）。
// 门禁的关键在 list/get 的 full：非成员时服务端就不返回摘要与角度细节，而不是让前端藏。
// 一条爆料（tip）可以拆成多个角度任务：同 tipId 的任务共享爆料信息，各带一个角度、独立认领。
// 认领后任务状态变 claimed，大厅列表（scope=market）只给 open，于是「认领完就消失」；
// 任务本身不删，放弃后回到大厅。
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename, stat } from "node:fs/promises";
import { join } from "node:path";

export const TASK_STATUS = ["open", "claimed", "submitted", "approved", "rejected"];

const fail = (status, message, extra) => Object.assign(new Error(message), { status, ...(extra || {}) });
const newId = () => "t_" + randomUUID().replace(/-/g, "").slice(0, 20);
const nowIso = () => new Date().toISOString();

/** 标签：接受字符串数组，或雷达那种 {label, cls} 对象数组 */
const cleanTags = (v) => (Array.isArray(v) ? v : [])
  .map((x) => (typeof x === "string" ? x : (x && x.label) || ""))
  .map((s) => String(s).trim())
  .filter(Boolean)
  .slice(0, 6);

const cleanAngle = (a) => {
  if (!a || typeof a !== "object") return null;
  const title = String(a.title || "").trim().slice(0, 40);
  if (!title) return null;
  return {
    title,
    contrast: String(a.contrast || "").trim().slice(0, 90),
    audience: String(a.audience || "").trim().slice(0, 40),
    risk: String(a.risk || "").trim().slice(0, 90)
  };
};

export function createTaskStore(dataDir) {
  const dir = join(dataDir, "tasks");
  const indexPath = join(dir, "index.json");
  let index = null;
  let loadedMtimeMs = -1;
  let chain = Promise.resolve();

  /**
   * 读盘后缓存在内存；但 index.json 被外部改过（mtime 变了）就重新读盘。
   * 雷达每日脚本是直接写文件的，不这样做的话外部写入要等重启服务才生效。
   */
  async function ensure() {
    await mkdir(dir, { recursive: true });
    let st = null;
    try { st = await stat(indexPath); } catch (e) { /* 文件还不存在 */ }
    if (index && st && st.mtimeMs === loadedMtimeMs) return index;
    try {
      const parsed = JSON.parse(await readFile(indexPath, "utf8"));
      index = Array.isArray(parsed) ? parsed : [];
    } catch (e) { index = []; }
    loadedMtimeMs = st ? st.mtimeMs : -1;
    return index;
  }

  async function persist() {
    const tmp = indexPath + ".tmp";
    await writeFile(tmp, JSON.stringify(index, null, 2), "utf8");
    await rename(tmp, indexPath);
    try { loadedMtimeMs = (await stat(indexPath)).mtimeMs; } catch (e) { loadedMtimeMs = -1; }
  }

  function serial(fn) {
    const next = chain.then(fn, fn);
    chain = next.catch(() => {});
    return next;
  }

  /**
   * full=false：服务端就不下发摘要与角度细节（门禁真正生效的地方）。
   * 角度钩子（angleTitle）是公开的——它就是任务卡标题的一部分；反差/受众/风险入盟后才给。
   */
  function view(t, full) {
    const base = {
      id: t.id, title: t.title, tipId: t.tipId || "", topic: t.topic || "life",
      sourceName: t.sourceName || "", date: t.date || "", url: t.url || "",
      tier: t.tier || "", score: t.score || 0, status: t.status, reward: t.reward,
      tags: t.tags || [],
      angleTitle: t.angle ? t.angle.title : "",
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
      base.angle = t.angle || null;
    }
    return base;
  }

  /** 一条任务的公共字段（create / createFromTip 共用） */
  function baseRecord(input) {
    return {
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
      tags: cleanTags(input.tags),
      topic: input.topic === "bci" ? "bci" : "life"
    };
  }

  return {
    dir,

    /**
     * scope=market 只给待认领（认领完就从大厅消失）；mine 给自己的；review 给待审的；all 全给。
     * 老数据没有 tipId/angle/tags 也能正常读（各自兜空）。
     */
    async list({ full = false, scope = "market", userId = "" } = {}) {
      await ensure();
      let rows = index;
      if (scope === "market") rows = rows.filter((t) => t.status === "open");
      else if (scope === "mine") rows = rows.filter((t) => t.claimedBy && t.claimedBy === userId);
      else if (scope === "review") rows = rows.filter((t) => t.status === "submitted");
      return [...rows]
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .map((t) => view(t, full));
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
          id: newId(), title, tipId: String(input.tipId || "").trim(),
          ...baseRecord(input),
          angle: cleanAngle(input.angle),
          status: "open", reward: Number(input.reward) || 0,
          claimedBy: null, claimedAt: null, projectId: null, submittedAt: null,
          reviewedAt: null, reviewNote: "", createdAt: nowIso()
        };
        index.push(t);
        await persist();
        return view(t, true);
      });
    },

    /**
     * 一条爆料按解读角度拆成 N 个任务（同 tipId）。
     * 幂等：同 tipId 已有任务就不再创建，避免重复发布。
     */
    async createFromTip({ tip = {}, angles = [], reward = 0 }) {
      await ensure();
      const title = String(tip.title || "").trim();
      if (!title) throw fail(400, "爆料必须有标题");
      const list = (Array.isArray(angles) ? angles : []).map(cleanAngle).filter(Boolean);
      if (!list.length) throw fail(400, "至少要有一个解读角度");
      return serial(async () => {
        const tipId = String(tip.id || "").trim() || ("tip_" + randomUUID().replace(/-/g, "").slice(0, 16));
        const existing = index.filter((t) => t.tipId === tipId);
        if (existing.length) return { tipId, created: [], existing: existing.map((t) => view(t, true)) };

        const created = list.map((angle) => ({
          id: newId(), title, tipId,
          ...baseRecord(tip),
          angle,
          status: "open", reward: Number(reward) || 0,
          claimedBy: null, claimedAt: null, projectId: null, submittedAt: null,
          reviewedAt: null, reviewNote: "", createdAt: nowIso()
        }));
        index.push(...created);
        await persist();
        return { tipId, created: created.map((t) => view(t, true)), existing: [] };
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

    /** 认领人放弃：任务回到待认领；交付痕迹一并清掉，免得被别人认领后看到旧工程 */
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
        t.projectId = null;
        t.submittedAt = null;
        t.reviewedAt = null;
        t.reviewNote = "";
        await persist();
        return view(t, true);
      });
    }
  };
}
