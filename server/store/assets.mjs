// 资产库存储层：磁盘文件 + JSON 索引。
// 刻意放在一个薄接口后面，后期迁线上时把 read/write 换成对象存储 + 数据库即可，
// 上层（HTTP 路由、Agent 工具）不感知。
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, unlink, rename } from "node:fs/promises";
import { join, extname, basename } from "node:path";

export const ASSET_TYPES = ["master", "cover", "slide", "sticker", "audio"];

const EXT_MIME = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".gif": "image/gif", ".bmp": "image/bmp", ".avif": "image/avif", ".svg": "image/svg+xml",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".m4v": "video/x-m4v",
  ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".wav": "audio/wav", ".ogg": "audio/ogg",
  ".oga": "audio/ogg", ".flac": "audio/flac", ".aac": "audio/aac", ".opus": "audio/opus"
};

export function mimeFromName(name, fallback) {
  const ext = extname(String(name || "")).toLowerCase();
  return EXT_MIME[ext] || fallback || "application/octet-stream";
}

/** 只读文件头，不解码整图。认不出来就返回 null，不影响入库。 */
export function sniffImageSize(buf) {
  if (!buf || buf.length < 24) return null;
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  // GIF
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) {
    return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  }
  // WebP
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    const fmt = buf.toString("ascii", 12, 16);
    if (fmt === "VP8 ") return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    if (fmt === "VP8L") {
      const b = buf.readUInt32LE(21);
      return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
    }
    if (fmt === "VP8X") return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
    return null;
  }
  // JPEG：扫描 SOF 段
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
      if (i + 4 >= buf.length) break;
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}

export function createAssetStore(dataDir) {
  const dir = join(dataDir, "assets");
  const indexPath = join(dir, "index.json");
  let index = null;
  let chain = Promise.resolve();   // 串行化写操作，避免并发写丢索引

  async function ensure() {
    if (index) return index;
    await mkdir(dir, { recursive: true });
    try {
      const raw = await readFile(indexPath, "utf8");
      const parsed = JSON.parse(raw);
      index = Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      index = [];
    }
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

  return {
    dir,

    async list(type) {
      const all = await ensure();
      const rows = type ? all.filter((a) => a.type === type) : all;
      return [...rows].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    },

    async get(id) {
      const all = await ensure();
      return all.find((a) => a.id === id) || null;
    },

    filePath(asset) {
      return join(dir, asset.file);
    },

    /**
     * @param {{type:string, name:string, bytes:Buffer, mime?:string, source?:string,
     *          license?:string, attribution?:string, tags?:string[], meta?:object}} input
     */
    async add(input) {
      if (!ASSET_TYPES.includes(input.type)) throw new Error(`未知资产类型：${input.type}`);
      if (!input.bytes || !input.bytes.length) throw new Error("文件内容为空");
      await ensure();

      const id = "a_" + randomUUID().replace(/-/g, "").slice(0, 20);
      const safeName = basename(String(input.name || "file")).replace(/[^\w.\-一-龥]+/g, "_").slice(0, 120) || "file";
      const ext = extname(safeName).toLowerCase() || ".bin";
      const file = `${id}${ext}`;
      const mime = input.mime || mimeFromName(safeName);
      const size = sniffImageSize(input.bytes);

      await writeFile(join(dir, file), input.bytes);

      const asset = {
        id,
        type: input.type,
        name: safeName,
        file,
        mime,
        bytes: input.bytes.length,
        width: size ? size.width : null,
        height: size ? size.height : null,
        createdAt: new Date().toISOString(),
        source: input.source || "upload",
        license: input.license || "",
        attribution: input.attribution || "",
        tags: input.tags || [],
        meta: input.meta || {}
      };

      return serial(async () => {
        index.push(asset);
        await persist();
        return asset;
      });
    },

    async remove(id) {
      await ensure();
      return serial(async () => {
        const i = index.findIndex((a) => a.id === id);
        if (i === -1) return false;
        const [asset] = index.splice(i, 1);
        await persist();
        try { await unlink(join(dir, asset.file)); } catch (e) { /* 索引已删，文件缺失不算失败 */ }
        return true;
      });
    },

    async update(id, patch) {
      await ensure();
      return serial(async () => {
        const asset = index.find((a) => a.id === id);
        if (!asset) return null;
        for (const k of ["name", "tags", "license", "attribution", "meta"]) {
          if (patch[k] !== undefined) asset[k] = patch[k];
        }
        await persist();
        return asset;
      });
    }
  };
}
