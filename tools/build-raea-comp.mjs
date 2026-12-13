// 生成 server/raea/comp.tsx：把抽出的模板模块内联进 composition。
// raea 把入口 .tsx 暂存到临时目录再打包，相对导入解析不到，
// 所以 composition 必须是自包含的单文件（只 import "raea" 自己的包）。
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const SRC = join(ROOT, "src", "raea-comp.tsx");
const TPL = join(ROOT, "dist", "template.mjs");
const OUT = join(ROOT, "server", "raea", "comp.tsx");
const MARK = "// @@TEMPLATE@@";

const head = readFileSync(SRC, "utf8");
if (!head.includes(MARK)) throw new Error(`src/raea-comp.tsx 里找不到 ${MARK}`);
if (head.split(MARK).length !== 2) throw new Error(`${MARK} 只能出现一次`);

let tpl = readFileSync(TPL, "utf8");
// 内联：去掉模块级 export，避免和 composition 自己的 W/H 撞名
tpl = tpl
  .replace(/^export const W = 1080;\r?\n/m, "")
  .replace(/^export const H = 1920;\r?\n/m, "")
  .replace(/^export function createTemplate/m, "function createTemplate");
if (/^export /m.test(tpl)) throw new Error("模板模块里还有没处理掉的 export");

const out = head.replace(MARK, () => tpl);   // 用函数替换，避免 $ 被当替换模式
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, out, "utf8");
console.log(`✅ ${OUT}（${(out.length / 1024).toFixed(1)} KB，内联模板 ${(tpl.length / 1024).toFixed(1)} KB）`);
