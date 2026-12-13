// 工程存储：每个工程一个 JSON 文件。
// payload 结构沿用工坊 saveProjectJson() 的字段，素材改用 assets 引用（assetId），
// 具体字段含义见前端 StudioBridge.saveProjectJson(true)。
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, unlink, rename, readdir } from "node:fs/promises";
import { join } from "node:path";

const ID_RE = /^[a-zA-Z0-9_-]{6,64}$/;

export function createProjectStore(dataDir) {
  const dir = join(dataDir, "projects");

  async function ensure() { await mkdir(dir, { recursive: true }); }
  const pathOf = (id) => join(dir, `${id}.json`);

  return {
    dir,

    async list() {
      await ensure();
      const files = await readdir(dir);
      const out = [];
      for (const f of files) {
        if (!f.endsWith(".json")) continue;
        try {
          const cfg = JSON.parse(await readFile(join(dir, f), "utf8"));
          out.push({
            id: cfg.id || f.replace(/\.json$/, ""),
            name: cfg.name || "未命名工程",
            savedAt: cfg.savedAt || "",
            slides: Array.isArray(cfg.slides) ? cfg.slides.length : 0,
            headline1: cfg.headline1 || ""
          });
        } catch (e) { /* 坏文件跳过，不影响列表 */ }
      }
      return out.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
    },

    async get(id) {
      if (!ID_RE.test(id)) return null;
      try { return JSON.parse(await readFile(pathOf(id), "utf8")); } catch (e) { return null; }
    },

    async save(id, payload) {
      if (!ID_RE.test(id)) throw new Error("工程 ID 非法");
      await ensure();
      const cfg = { ...payload, id, savedAt: new Date().toISOString() };
      const tmp = pathOf(id) + ".tmp";
      await writeFile(tmp, JSON.stringify(cfg, null, 2), "utf8");
      await rename(tmp, pathOf(id));
      return cfg;
    },

    async create(payload) {
      return this.save("p_" + randomUUID().replace(/-/g, "").slice(0, 20), payload);
    },

    async remove(id) {
      if (!ID_RE.test(id)) return false;
      try { await unlink(pathOf(id)); return true; } catch (e) { return false; }
    }
  };
}
