// 开源配乐：Wikimedia Commons 搜曲 + 下载入库。
// Commons 的音频多为 ogg/flac/opus，Safari 不可解码，导入时统一转码成 m4a（AAC）。
// 许可证与署名写进资产元数据，界面与导出说明里都要带出来。
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { writeFile as fsWriteFile, readFile as fsReadFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER = join(HERE, "..");
const API = "https://commons.wikimedia.org/w/api.php";
const UA = "Mozilla/5.0 (compatible; RaibbitAIPipeline/1.0; local single-user app)";

export function findFfmpeg() {
  // 优先环境变量，其次用户主目录下的 .raea，最后 PATH
  const home = process.env.USERPROFILE || process.env.HOME || "";
  const candidates = [
    process.env.RAIBBIT_FFMPEG,
    home ? join(home, ".raea", "bin", "ffmpeg.exe") : "",
    join(SERVER, "..", ".raea", "bin", "ffmpeg.exe"),
    "ffmpeg"
  ].filter(Boolean);
  for (const c of candidates) {
    if (c === "ffmpeg" || existsSync(c)) return c;
  }
  return null;
}

const stripHtml = (s) => String(s || "").replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

/** Commons 的 imageinfo url 带 utm 追踪参数，去掉后下载更稳 */
const cleanUrl = (u) => {
  try { const x = new URL(u); for (const k of [...x.searchParams.keys()]) if (k.startsWith("utm_")) x.searchParams.delete(k); return x.toString(); }
  catch (e) { return u; }
};

/** 带一次重试的下载（Commons 偶尔瞬时 502 / 连接重置） */
async function fetchWithRetry(url, options = {}, tries = 2) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, options);
      if (r.ok) return r;
      last = new Error(`下载失败 HTTP ${r.status}`);
    } catch (e) { last = e; }
    if (i < tries - 1) await new Promise((r) => setTimeout(r, 400));
  }
  throw last;
}

function metaValue(ext, key) {
  const v = ext && ext[key];
  return stripHtml(v && v.value);
}

/** Commons 搜曲。返回给前端列表（不含字节），点「导入」再走 downloadAndImport。 */
export async function searchMusic(query, limit = 12) {
  const q = String(query || "").trim();
  if (!q) return [];
  const url = new URL(API);
  url.search = new URLSearchParams({
    action: "query", generator: "search",
    gsrsearch: `${q} filetype:audio`, gsrnamespace: "6",
    gsrlimit: String(Math.min(24, Math.max(1, Number(limit) || 12))),
    prop: "imageinfo",
    iiprop: "url|mime|size|extmetadata|metadata",
    format: "json"
  }).toString();

  const r = await fetchWithRetry(url, { headers: { "user-agent": UA } });
  const json = await r.json();
  const pages = Object.values(json.query?.pages || {});

  return pages.map((page) => {
    const ii = (page.imageinfo || [])[0] || {};
    const ext = ii.extmetadata || {};
    const md = ii.metadata || [];
    const playtime = md.find((x) => x.name === "playtime_seconds");
    const dur = playtime ? Number(playtime.value) : 0;
    return {
      title: page.title || "",
      name: String(page.title || "").replace(/^File:/i, ""),
      url: cleanUrl(ii.url || ""),
      descriptionUrl: ii.descriptionurl || "",
      mime: ii.mime || "",
      bytes: Number(ii.size) || 0,
      seconds: Number.isFinite(dur) ? Math.round(dur) : 0,
      license: metaValue(ext, "LicenseShortName") || metaValue(ext, "UsageTerms") || "",
      licenseUrl: metaValue(ext, "LicenseUrl"),
      artist: metaValue(ext, "Artist") || metaValue(ext, "Credit") || "",
      attributionRequired: /yes|true/i.test(metaValue(ext, "AttributionRequired"))
    };
  }).filter((x) => x.url && /\.(ogg|oga|opus|flac|mp3|m4a|wav|aac)(\?|$)/i.test(x.url));
}

/** 下载一首 Commons 曲目，转码 m4a 后交给 assets.add（由调用方传入）。 */
export async function downloadAndImport(track, assets) {
  if (!track || !/^https:\/\/(upload\.wikimedia\.org|commons\.wikimedia\.org)\//i.test(track.url || "")) {
    throw new Error("曲源必须是 Wikimedia Commons 的 https 链接");
  }
  const r = await fetchWithRetry(cleanUrl(track.url), { headers: { "user-agent": UA }, redirect: "follow" });
  const buf = Buffer.from(await r.arrayBuffer());
  if (!buf.length) throw new Error("下载到的文件为空");

  const ffmpeg = findFfmpeg();
  const ext = /\.mp3$/i.test(track.name) ? "mp3" : "m4a";
  let out = buf;
  let mime = r.headers.get("content-type") || "audio/mpeg";
  if (ffmpeg && !/\.mp3$/i.test(track.name)) {
    out = await transcode(ffmpeg, buf, "m4a");
    mime = "audio/mp4";
  }

  const attribution = [track.artist, track.license, track.licenseUrl].filter(Boolean).join(" · ");
  return assets.add({
    type: "audio",
    name: `${String(track.name || "配乐").replace(/\.(ogg|oga|opus|flac|mp3|m4a|wav|aac)$/i, "")}.${ext}`,
    bytes: out,
    mime,
    source: "wikimedia-commons",
    license: track.license || "",
    attribution,
    tags: ["bgm", "commons"],
    meta: {
      title: track.title,
      descriptionUrl: track.descriptionUrl,
      artist: track.artist,
      licenseUrl: track.licenseUrl,
      seconds: track.seconds
    }
  });
}

function transcode(ffmpeg, input, targetExt) {
  return new Promise((resolve, reject) => {
    // raea 自带的 ffmpeg 是精简构建（没有 libmp3lame，aac→pipe 的 ipod muxer 也不稳），
    // 先落临时文件、用 aac 转 m4a 再读回来，全程 %TEMP%，用完即删。
    let dir;
    try { dir = mkdtempSync(join(tmpdir(), "raibbit-music-")); }
    catch (e) { return reject(e); }
    const inFile = join(dir, "in.audio");
    const outFile = join(dir, "out.m4a");
    const args = ["-hide_banner", "-loglevel", "error", "-i", inFile, "-vn", "-ac", "2", "-b:a", "128k", "-c:a", "aac", outFile, "-y"];

    (async () => {
      try {
        await fsWriteFile(inFile, input);
      } catch (e) { try { rmSync(dir, { recursive: true, force: true }); } catch (_) {} return reject(e); }
      const p = spawn(ffmpeg, args, { windowsHide: true });
      let err = "";
      p.stderr.on("data", (c) => { err += c.toString(); });
      p.on("error", (e) => { try { rmSync(dir, { recursive: true, force: true }); } catch (_) {} reject(e); });
      p.on("close", async (code) => {
        try {
          if (code !== 0) throw new Error(`音频转码失败：${err.slice(-300)}`);
          resolve(await fsReadFile(outFile));
        } catch (e) { reject(e); }
        finally { try { rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
      });
    })();
  });
}
