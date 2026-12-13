// 密码哈希与内存会话。
// 密码只存 scrypt 哈希（不存明文、不写日志）；token 只在内存里，服务重启即失效，避免落盘泄露。
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const SESSION_TTL_MS = 7 * 24 * 3600 * 1000;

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

/** token → { userId, at }；过期自动清掉 */
export function createSessions() {
  const map = new Map();

  function sweep() {
    const now = Date.now();
    for (const [t, s] of map) if (now - s.at > SESSION_TTL_MS) map.delete(t);
  }

  return {
    issue(userId) {
      sweep();
      const token = randomBytes(32).toString("hex");
      map.set(token, { userId, at: Date.now() });
      return token;
    },
    get(token) {
      if (!token) return null;
      const s = map.get(token);
      if (!s) return null;
      if (Date.now() - s.at > SESSION_TTL_MS) { map.delete(token); return null; }
      return s.userId;
    },
    revoke(token) { map.delete(token); },
    size() { sweep(); return map.size; }
  };
}

/** 从请求头取 token（只认 Bearer，避免被 URL/日志带出去） */
export function tokenFromReq(req) {
  const h = req.headers.authorization || "";
  const m = /^Bearer\s+([A-Za-z0-9]+)$/.exec(h.trim());
  return m ? m[1] : "";
}
