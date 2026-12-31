/**
 * 回填：给线上已有的旧任务补 topic 字段（bci / life）。
 * 只改缺 topic 的任务，按标题+角度+信源关键词判定；已有 topic 的不动。
 * 用法：node tools/backfill-topic.mjs [--dry-run]（在服务器上运行）
 */
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";

const FILE = "server/data/tasks/index.json";
const DRY = process.argv.includes("--dry-run");
const BCI = /\b(brain[- ]computer|bci|neuralink|synchron|precision neuro|cortical labs|neural code|brain implant|brain surgery|brainwaves?|mind[- ]reading|robotic arm|paralysis|paralyzed|spinal cord|\bals\b|inner speech|retinal implant|neuromodulation|biocomputer|organoid|neural|neuro|brain|cortex|stroke|epilepsy|dementia|alzheimer|parkinson|depression|schizophrenia|autism|memory|sleep|cognitive|consciousness|telepathy|electrode|implant|dopamine|脊髓|脑机|脑控|神经|脑|帕金森|阿尔茨海默|痴呆|癫痫|抑郁|失眠|记忆|意识)\b/i;

let list = JSON.parse(readFileSync(FILE, "utf8"));
let changed = 0, bci = 0, life = 0;
for (const t of list) {
  if (t.topic === "bci" || t.topic === "life") continue;
  const text = [t.title, t.angleTitle, t.sourceName, t.summary].filter(Boolean).join(" ");
  t.topic = BCI.test(text) ? "bci" : "life";
  changed++;
  if (t.topic === "bci") bci++; else life++;
}
console.log(`共 ${list.length} 个任务，回填 ${changed} 个（脑机 ${bci} / 生命科学 ${life}）`);
if (DRY) { console.log("dry-run，不写盘"); process.exit(0); }
if (!changed) { console.log("无需写盘"); process.exit(0); }
copyFileSync(FILE, FILE + ".bak-topic-" + Date.now());
const tmp = FILE + ".tmp-topic";
writeFileSync(tmp, JSON.stringify(list, null, 2), "utf8");
const { renameSync } = await import("node:fs");
renameSync(tmp, FILE);
console.log("已写盘（已备份）");
