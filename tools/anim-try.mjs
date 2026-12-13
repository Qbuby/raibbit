// 开发用：不经 HTTP，直接走 server/anim 把一个模板渲出来，看质检结论和耗时。
//   node tools/anim-try.mjs <模板id|builtin|source.tsx> [props的JSON] [秒数] [宽] [高] [输出目录]
//   node tools/anim-try.mjs builtin            → 四个内置模板各渲一遍（用各自的示例参数）
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { checkBuiltin, listTemplates, renderAnimation } from "../server/anim/index.mjs";

const [what = "builtin", propsJson = "{}", seconds = "5", width = "", height = "", outArg = ""] = process.argv.slice(2);
const out = outArg || join(tmpdir(), "raibbit-anim-try");
await mkdir(out, { recursive: true });

// 测试用的素材库替身：只落盘，不进真索引
const store = {
  async add(input) {
    const file = join(out, input.name);
    await writeFile(file, input.bytes);
    return { id: "try", name: input.name, bytes: input.bytes.length, file, meta: input.meta };
  },
};

async function run(label, input) {
  const t0 = Date.now();
  try {
    const r = await renderAnimation({ ...input, dataDir: "", assets: store });
    const c = r.check;
    console.log(`\n■ ${label}  OK  ${r.ms.total} ms（${r.ms.frame} ms/帧）→ ${r.asset.file}  ${r.size.width}×${r.size.height} ${r.size.seconds}s`);
    console.log(`  质检：${c.passed ? "通过" : "未通过"}  error ${c.errors} / warn ${c.warns} / note ${c.notes}`);
    for (const f of c.findings) console.log(`  [${f.level}] ${f.check}: ${f.says}`);
    for (const w of r.warnings) console.log(`  [模板] ${w}`);
  } catch (e) {
    console.log(`\n■ ${label}  FAIL ${Date.now() - t0} ms  status=${e && e.status}  ${e && e.message}`);
    if (e && e.component) console.log(`  出错组件：${e.component}`);
  }
}

if (what === "builtin") {
  console.log("内置模板源码检查：", JSON.stringify(await checkBuiltin()));
  for (const t of await listTemplates("")) await run(t.id, { template: t.id, props: t.sample, seconds: Number(seconds) || 5 });
} else if (what.endsWith(".tsx")) {
  const { readFile } = await import("node:fs/promises");
  await run(what, { source: await readFile(what, "utf8"), props: JSON.parse(propsJson), seconds: Number(seconds) || 5, width: Number(width) || undefined, height: Number(height) || undefined });
} else {
  await run(what, { template: what, props: JSON.parse(propsJson), seconds: Number(seconds) || 5, width: Number(width) || undefined, height: Number(height) || undefined });
}
console.log(`\n输出目录：${out}`);
