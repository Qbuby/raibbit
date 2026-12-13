// 读 TTF 的 name 表，打印版权 / 许可字段。用法：node tools/font-name.mjs <字体文件>
import { readFileSync } from "node:fs";

const file = process.argv[2];
if (!file) { console.error("用法：node tools/font-name.mjs <字体文件>"); process.exit(2); }
const buf = readFileSync(file);
const numTables = buf.readUInt16BE(4);
let nameOff = -1;
for (let i = 0; i < numTables; i += 1) {
  const at = 12 + i * 16;
  if (buf.toString("latin1", at, at + 4) === "name") { nameOff = buf.readUInt32BE(at + 8); break; }
}
if (nameOff < 0) { console.error("没有 name 表"); process.exit(1); }
const count = buf.readUInt16BE(nameOff + 2);
const strOff = nameOff + buf.readUInt16BE(nameOff + 4);
const want = new Set([0, 1, 5, 13, 14]);
const seen = new Set();
for (let i = 0; i < count; i += 1) {
  const at = nameOff + 6 + i * 12;
  const platform = buf.readUInt16BE(at);
  const encoding = buf.readUInt16BE(at + 2);
  const lang = buf.readUInt16BE(at + 4);
  const nameId = buf.readUInt16BE(at + 6);
  const len = buf.readUInt16BE(at + 8);
  const off = buf.readUInt16BE(at + 10);
  if (!want.has(nameId)) continue;
  // 只取英文（lang 0x409 之外跳过），Windows 记录优先
  if (platform === 3 && encoding === 1 && lang === 0x409) {
    const text = buf.subarray(strOff + off, strOff + off + len).swap16().toString("utf16le");
    const key = `${nameId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    console.log(`[${nameId}] ${text.replace(/\s+/g, " ").slice(0, 400)}`);
  }
}
