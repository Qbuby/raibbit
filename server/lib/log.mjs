// 运行日志。服务是计划任务拉起来的，没有控制台：出问题的原因只有落到文件里才看得到。
import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const MAX_BYTES = 2 * 1024 * 1024;

const text = (a) => {
  if (a instanceof Error) return a.stack || a.message;
  if (typeof a === "string") return a;
  try { return JSON.stringify(a); } catch (e) { return String(a); }
};

/** 浏览器中途掐断连接时流上抛的错：请求已经没了，服务本身没事 */
const isClientDisconnect = (err) => /aborted|EPIPE|ECONNRESET|ERR_STREAM_PREMATURE_CLOSE|ERR_STREAM_DESTROYED/.test(String((err && (err.code || err.message)) || err));

/**
 * console.log/warn/error 同步抄一份到 <dataDir>/server.log，并记下没接住的异常。
 * 必须在其它模块打日志之前调用。写文件用同步接口：崩溃退出前那一行必须落盘。
 */
export function attachLogging(dataDir) {
  const file = join(dataDir, "server.log");
  const write = (line) => { try { appendFileSync(file, line); } catch (e) { /* 日志写不进去也不能影响服务 */ } };
  const stamp = () => new Date().toISOString().replace("T", " ").slice(0, 19);

  for (const level of ["log", "warn", "error"]) {
    const orig = console[level].bind(console);
    console[level] = (...args) => {
      write(`${stamp()} [${level}] ${args.map(text).join(" ")}\n`);
      try { orig(...args); } catch (e) { /* 没有控制台时写 stdout 会抛，忽略 */ }
    };
  }

  process.on("uncaughtException", (err) => {
    write(`${stamp()} [crash] ${text(err)}\n`);
    if (isClientDisconnect(err)) return;
    process.exit(1);
  });
  process.on("unhandledRejection", (err) => { console.error("[raibbit] 未处理的 Promise 拒绝：", err); });
  process.on("warning", (w) => { console.warn("[raibbit] node 警告：", w && w.message); });
  process.on("exit", (code) => { write(`${stamp()} [exit] code=${code}\n`); });

  // 日志太长就轮转一次
  try {
    mkdirSync(dataDir, { recursive: true });
    if (statSync(file).size > MAX_BYTES) renameSync(file, `${file}.old`);
  } catch (e) { /* 还没有日志文件 */ }
  console.log(`[raibbit] 运行日志： ${file}`);
}
