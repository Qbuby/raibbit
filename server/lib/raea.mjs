// raea 引擎调用层：只管「找到 raea、起进程、收结果」，不含业务。
// raea 把 React/TSX 写的 composition 渲染成 MP4/PNG；每次渲染结束会自带一道质检（raea check）。
import { spawn, execFile } from "node:child_process";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const WIN = process.platform === "win32";
const EXE = WIN ? "raea.exe" : "raea";
const NOT_FOUND = "未找到 raea 引擎。把 raea 装到 ~/.raea/bin，或用环境变量 RAEA_BIN 指向可执行文件。";

let found = null; // { exe, version } | { exe: null, error }
let foundAt = 0;

function versionOf(exe) {
  return new Promise((resolve) => {
    execFile(exe, ["--version"], { windowsHide: true, timeout: 8000 }, (err, stdout) => resolve(err ? null : String(stdout || "").trim()));
  });
}

/** 找 raea：环境变量 RAEA_BIN → ~/.raea/bin → PATH。找不到的结果只缓存 30 秒，装好引擎不用重启服务。 */
export async function findRaea() {
  if (found && (found.exe || Date.now() - foundAt < 30000)) return found;
  for (const exe of [process.env.RAEA_BIN, join(homedir(), ".raea", "bin", EXE), EXE].filter(Boolean)) {
    if (exe !== EXE) {
      try { await access(exe); } catch { continue; }
    }
    const version = await versionOf(exe);
    if (!version) continue;
    found = { exe, version };
    foundAt = Date.now();
    return found;
  }
  found = { exe: null, error: NOT_FOUND };
  foundAt = Date.now();
  return found;
}

/** 结束整棵进程树（Windows 上只杀 raea.exe 会留下它的渲染子进程） */
function killTree(child) {
  if (!child.pid) return;
  if (WIN) {
    try { execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }, () => {}); } catch { child.kill(); }
  } else {
    try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
  }
}

/**
 * 跑一次 raea。永不 reject：超时、被中止、起不来都落在结果里。
 * raea 会往 cwd 写 review/goal.json，所以每个任务都要在自己的目录里跑。
 */
export function runRaea(exe, args, { cwd, timeoutMs = 240000, signal } = {}) {
  return new Promise((resolve) => {
    const fail = (stderr) => resolve({ code: -1, stdout: "", stderr, ms: 0, timedOut: false, aborted: false });
    const t0 = Date.now();
    let child;
    try {
      child = spawn(exe, args, { cwd, windowsHide: true, detached: !WIN, stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      fail(String((e && e.message) || e));
      return;
    }
    let out = "";
    let err = "";
    let timedOut = false;
    let aborted = false;
    const cap = (s) => (s.length > 200000 ? `${s.slice(0, 200000)}\n…(截断)` : s);
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", (e) => { err += String((e && e.message) || e); });
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeoutMs);
    const onAbort = () => { aborted = true; killTree(child); };
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    }
    child.on("close", (code) => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve({ code, stdout: cap(out), stderr: cap(err), ms: Date.now() - t0, timedOut, aborted });
    });
  });
}

const ANSI = /\x1b\[[0-9;]*m/g;
const REACT_INTERNAL = /^(renderWithHooks|updateFunctionComponent|beginWork|performUnitOfWork|workLoopSync|renderRootSync|performWorkOnRoot|performSyncWorkOnRoot|flushSyncWorkAcrossRoots_impl)$/;
const REFUSE_REASONS = [
  [/couldn't bundle ([^\s:]+):/, "打包失败"],
  [/the composition threw at frame (\d+)/, "动画在第 $1 帧抛错"],
  [/No composition/, "没找到 Composition"],
];

/**
 * 从 raea 的 stdout 判断这次渲染成没成。退出码不可靠（质检不过也是 1），看首行：
 *   APPLIED …              渲染成功
 *   APPLIED … + FAILED …   渲染成功，但自带质检有 error（视频本身完整可用）
 *   REFUSED …              没出片（打包失败 / composition 抛错）
 */
export function parseRenderStatus(stdout) {
  const text = String(stdout || "").replace(ANSI, "");
  const lines = text.split(/\r?\n/);
  const first = lines.map((l) => l.trim()).find((l) => /^(APPLIED|REFUSED)/.test(l)) || "";
  if (/^REFUSED/.test(first)) {
    // 引擎给的调用栈指向打包后的 bundle.js，对作者没用；只留出错的那句 + 出错的组件名
    const body = text.slice(text.indexOf("REFUSED") + "REFUSED".length);
    const stack = [...body.matchAll(/^\s+at (\S+) \(bundle\.js:/gm)].map((m) => m[1]).filter((n) => !REACT_INTERNAL.test(n));
    const end = body.indexOf("; no frame was written");
    const head = (end >= 0 ? body.slice(0, end) : body).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("at ")).join(" ");
    let message = head;
    for (const [re, label] of REFUSE_REASONS) {
      const m = head.match(re);
      if (m) {
        message = `${label.replace("$1", m[1])}：${head.slice(m.index + m[0].length).replace(/^[^:]*: /, "").trim()}`;
        break;
      }
    }
    return { ok: false, kind: "refused", message: message.slice(0, 600), component: stack[0] || null };
  }
  const frame = first.match(/\(([\d.]+) ms a frame/);
  return {
    ok: true,
    kind: "applied",
    checkFailed: lines.some((l) => l.trim().startsWith("FAILED")),
    msPerFrame: frame ? Number(frame[1]) : null,
    rendered: Number((first.match(/(\d+) frames rendered/) || [])[1] || 0),
  };
}
