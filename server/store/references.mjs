// 参考爆款基准存储：data/references/index.json + 串行写链（照 tasks.mjs 范式）。
// 一条参考 = 用户给的历史爆款/同赛道优秀视频（任一数据 2000+），带抽帧结构画像，供 RSI 对标。
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";

const fail = (status, message, extra) => Object.assign(new Error(message), { status, ...(extra || {}) });
const newId = () => "r_" + randomUUID().replace(/-/g, "").slice(0, 20);
const nowIso = () => new Date().toISOString();

export function createReferenceStore(dataDir) {
  const dir = join(dataDir, "references");
  const indexPath = join(dir, "index.json");
  let index = null;
  let chain = Promise.resolve();

  async function ensure() {
    if (index) return index;
    await mkdir(dir, { recursive: true });
    try { const p = JSON.parse(await readFile(indexPath, "utf8")); index = Array.isArray(p) ? p : []; }
    catch { index = []; }
    return index;
  }
  async function persist() {
    const tmp = indexPath + ".tmp";
    await writeFile(tmp, JSON.stringify(index, null, 2), "utf8");
    await rename(tmp, indexPath);
  }
  function serial(fn) { const next = chain.then(fn, fn); chain = next.catch(() => {}); return next; }

  return {
    dir,
    async list() {
      await ensure();
      return [...index].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    },
    async get(id) { await ensure(); return index.find((r) => r.id === id) || null; },
    async add(input) {
      await ensure();
      return serial(async () => {
        const title = String(input.title || "").trim();
        if (!title) throw fail(400, "参考片必须有标题");
        const rec = {
          id: newId(), title,
          platform: String(input.platform || "抖音"),
          metrics: input.metrics && typeof input.metrics === "object" ? input.metrics : {},
          isBenchmark: Boolean(input.isBenchmark),
          videoAssetId: String(input.videoAssetId || ""),
          frames: Array.isArray(input.frames) ? input.frames : [],
          profile: input.profile && typeof input.profile === "object" ? input.profile : {},
          createdAt: nowIso()
        };
        index.push(rec);
        await persist();
        return rec;
      });
    },
    async updateProfile(id, profile) {
      await ensure();
      return serial(async () => {
        const r = index.find((x) => x.id === id);
        if (!r) throw fail(404, "参考片不存在");
        r.profile = profile;
        await persist();
        return r;
      });
    },
    async remove(id) {
      await ensure();
      return serial(async () => {
        const before = index.length;
        index = index.filter((x) => x.id !== id);
        if (index.length === before) throw fail(404, "参考片不存在");
        await persist();
        return { ok: true };
      });
    }
  };
}
