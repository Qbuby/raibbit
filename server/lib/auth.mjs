// 密码哈希与会话。
// 密码只存 scrypt 哈希（不存明文、不写日志）；token 只存 SHA-256 哈希，持久化到 data/sessions.json，
// 服务重启不会掉登录，72 小时后过期。
import { randomBytes, scryptSync, timingSafeEqual, createHash } from "node:crypto";
import { readFileSync, writeFileSync, renameSync, mkdirSync, chmodSync } from "node:fs";
import { dirname } from "node:path";

const SESSION_TTL_MS = 72 * 3600 * 1000;

export function hashPassword(password, salt) {
  const s = salt || randomBytes(16).toString("hex");
  const hash = scryptSync(String(password), s, 64).toString("hex");
  return { hash, salt: s };
}

export function verifyPassword(password, hash, salt) {
  try {
    const got = scryptSync(String(password), salt, 64);
    const want = Buffer.from(hash, "hex");
    return got.length === want.length && timingSafeEqual(got, want);
  } catch (e) { return false; }
}

/** token(哈希) → { userId, at }；可持久化到文件，过期自动清掉 */
export function createSessions({ file = "", ttlMs = SESSION_TTL_MS } = {}) {
  const map = new Map();
  const key = (t) => createHash("sha256").update(String(t)).digest("hex");

  function persist() {
    if (!file) return;
    try {
      mkdirSync(dirname(file), { recursive: true });
      const tmp = file + "." + process.pid + ".tmp";
      writeFileSync(tmp, JSON.stringify({ version: 1, sessions: Object.fromEntries(map) }), { mode: 0o600 });
      try { chmodSync(tmp, 0o600); } catch (e) { /* 忽略 */ }
      renameSync(tmp, file);
    } catch (e) { /* 磁盘异常不影响登录 */ }
  }
  function sweep() {
    const now = Date.now();
    let changed = false;
    for (const [t, s] of map) if (now - s.at > ttlMs) { map.delete(t); changed = true; }
    if (changed) persist();
  }
  if (file) {
    try {
      const raw = JSON.parse(readFileSync(file, "utf8"));
      const rows = raw && typeof raw === "object" && raw.sessions ? raw.sessions : raw;
      for (const [k, s] of Object.entries(rows || {})) {
        if (/^[a-f0-9]{64}$/.test(k) && s && typeof s.userId === "string" && Number.isFinite(s.at)) map.set(k, { userId: s.userId, at: s.at });
      }
    } catch (e) { /* 首次启动或文件损坏：空会话 */ }
  }
  sweep();

  return {
    issue(userId) {
      sweep();
      const token = randomBytes(32).toString("hex");
      map.set(key(token), { userId, at: Date.now() });
      persist();
      return token;
    },
    get(token) {
      if (!token) return null;
      const k = key(token), s = map.get(k);
      if (!s) return null;
      if (Date.now() - s.at > ttlMs) { map.delete(k); persist(); return null; }
      return s.userId;
    },
    revoke(token) { if (token && map.delete(key(token))) persist(); },
    size() { sweep(); return map.size; }
  };
}

/** 从请求头取 token（只认 Bearer，避免被 URL/日志带出去） */
export function tokenFromReq(req) {
  const h = req.headers.authorization || "";
  const m = /^Bearer\s+([A-Za-z0-9]+)$/.exec(h.trim());
  return m ? m[1] : "";
}
