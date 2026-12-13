// 用户与积分账本存储：index.json + 串行写链（照 assets.mjs 的范式）。
// 余额型读写必须串行，否则并发认领会把积分扣穿。
// 积分账本只追加、不改写：每一笔发放/扣费都有记录，余额 = 账本累计。
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";

export const MEMBER_FEE = 100;        // 一次性入盟费
export const SIGNUP_CREDITS = 120;    // 注册赠送的启动积分（够入盟 + 少量试错）
export const DEFAULT_REWARD = 60;     // 交付被采纳的默认奖励

const fail = (status, message, extra) => Object.assign(new Error(message), { status, ...(extra || {}) });
const newId = (prefix) => prefix + randomUUID().replace(/-/g, "").slice(0, 20);
const nowIso = () => new Date().toISOString();

export function createUserStore(dataDir) {
  const dir = join(dataDir, "users");
  const indexPath = join(dir, "index.json");
  const ledgerPath = join(dir, "credits.json");
  let index = null;
  let ledger = null;
  let chain = Promise.resolve();

  async function ensure() {
    if (index && ledger) return;
    await mkdir(dir, { recursive: true });
    try {
      const parsed = JSON.parse(await readFile(indexPath, "utf8"));
      index = Array.isArray(parsed) ? parsed : [];
    } catch (e) { index = []; }
    try {
      const parsed = JSON.parse(await readFile(ledgerPath, "utf8"));
      ledger = Array.isArray(parsed) ? parsed : [];
    } catch (e) { ledger = []; }
  }

  async function persist() {
    const a = indexPath + ".tmp";
    await writeFile(a, JSON.stringify(index, null, 2), "utf8");
    await rename(a, indexPath);
    const b = ledgerPath + ".tmp";
    await writeFile(b, JSON.stringify(ledger, null, 2), "utf8");
    await rename(b, ledgerPath);
  }

  function serial(fn) {
    const next = chain.then(fn, fn);
    chain = next.catch(() => {});
    return next;
  }

  /** 对外不暴露密码哈希 */
  const pub = (u) => (u ? { id: u.id, username: u.username, role: u.role, credits: u.credits, memberSince: u.memberSince || null, isMember: Boolean(u.memberSince), createdAt: u.createdAt } : null);

  return {
    dir,
    pub,

    async count() { await ensure(); return index.length; },

    async findByName(username) {
      await ensure();
      const name = String(username || "").trim().toLowerCase();
      return index.find((u) => u.username.toLowerCase() === name) || null;
    },

    async get(id) { await ensure(); return index.find((u) => u.id === id) || null; },

    async list() {
      await ensure();
      return index.map(pub).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    },

    async ledger(userId) {
      await ensure();
      return ledger.filter((e) => e.userId === userId).sort((a, b) => String(a.at).localeCompare(String(b.at)));
    },

    /** 注册：第一个用户自动成为管理员（单机自举） */
    async create({ username, passHash, salt }) {
      await ensure();
      const name = String(username || "").trim();
      if (name.length < 2 || name.length > 24) throw fail(400, "用户名要 2–24 个字符");
      if (await this.findByName(name)) throw fail(409, "这个用户名已被占用", { code: "name-taken" });
      return serial(async () => {
        const isFirst = index.length === 0;
        const user = {
          id: newId("u_"), username: name, passHash, salt,
          role: isFirst ? "admin" : "user",
          credits: 0, memberSince: null, createdAt: nowIso()
        };
        index.push(user);
        if (SIGNUP_CREDITS > 0) {
          user.credits += SIGNUP_CREDITS;
          ledger.push({ id: newId("c_"), userId: user.id, delta: SIGNUP_CREDITS, reason: "signup", ref: "", at: nowIso() });
        }
        await persist();
        return user;
      });
    },

    /** 发放/扣减积分（管理员发积分、任务奖励都走这里）。delta 可为负。 */
    async adjust(userId, delta, reason, ref = "") {
      await ensure();
      const n = Math.round(Number(delta) || 0);
      if (!n) throw fail(400, "数额必须是整数");
      return serial(async () => {
        const user = index.find((u) => u.id === userId);
        if (!user) throw fail(404, "用户不存在");
        if (user.credits + n < 0) throw fail(402, `积分不足：现有 ${user.credits}，需要 ${-n}`, { code: "need-credits", credits: user.credits, need: -n });
        user.credits += n;
        ledger.push({ id: newId("c_"), userId, delta: n, reason: String(reason || "adjust"), ref: String(ref || ""), at: nowIso() });
        await persist();
        return { user, entry: ledger[ledger.length - 1] };
      });
    },

    /** 扣入盟费并点亮勋章。余额不足直接抛 402。 */
    async joinAlliance(userId) {
      await ensure();
      return serial(async () => {
        const user = index.find((u) => u.id === userId);
        if (!user) throw fail(404, "用户不存在");
        if (user.memberSince) return { user, charged: 0 };
        if (user.credits < MEMBER_FEE) {
          throw fail(402, `入盟需要 ${MEMBER_FEE} 积分，现有 ${user.credits}`, { code: "need-credits", credits: user.credits, need: MEMBER_FEE });
        }
        user.credits -= MEMBER_FEE;
        user.memberSince = nowIso();
        ledger.push({ id: newId("c_"), userId, delta: -MEMBER_FEE, reason: "alliance-fee", ref: "", at: nowIso() });
        await persist();
        return { user, charged: MEMBER_FEE };
      });
    }
  };
}
