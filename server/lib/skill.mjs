// 读取 douyin-viral-news 技能原文，供文案工坊的提示词拼装使用。
// 技能目录是外部数据：只读、不执行里面的脚本；内容超长时按段落截断。
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

// 技能目录：优先环境变量，其次仓库内副本（skills/），最后退回本机默认位置
export const SKILL_DIR = process.env.RAIBBIT_SKILL_DIR
  || join(HERE, "..", "..", "skills", "douyin-viral-news");

const FILES = [
  ["viral-writing.md", "标题公式与四档 / 钩子库 / 4P 规范 / 反面案例", 9000],
  ["account-context.md", "账号画像与内容偏好", 2600]
];

/** 返回 { dir, ok, text, files }；读不到就 ok:false，调用方退回内置提示词 */
export async function loadSkillText() {
  const parts = [];
  const files = [];
  for (const [name, label, max] of FILES) {
    try {
      const raw = await readFile(join(SKILL_DIR, "references", name), "utf8");
      const text = raw.length > max ? raw.slice(0, max) + "\n…（原文更长，已截断）" : raw;
      parts.push(`\n===== 技能原文：${label}（${name}）=====\n${text}`);
      files.push({ name, ok: true, chars: raw.length });
    } catch (e) {
      files.push({ name, ok: false, error: e.code || String(e) });
    }
  }
  return { dir: SKILL_DIR, ok: parts.length > 0, text: parts.join("\n"), files };
}
