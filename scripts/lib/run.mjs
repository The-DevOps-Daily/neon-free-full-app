import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { openSync, writeSync, closeSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Every HTTP call has a deadline, so a hung request cannot stretch a timing.
export const fetchT = (url, opts = {}) => fetch(url, { signal: AbortSignal.timeout(30000), ...opts });
export const now = () => performance.now();

// A stamp of the code and inputs, so a result file can be traced to what produced it.
export function stamp() {
  const h = createHash("sha256");
  const files = ["neon.ts", "schema.sql", "functions/app.ts", "package.json", "package-lock.json"];
  for (const d of ["scripts", "scripts/lib"]) {
    for (const f of readdirSync(d)) if (f.endsWith(".mjs")) files.push(join(d, f));
  }
  for (const f of files.sort()) h.update(f).update(readFileSync(f));
  let commit = "uncommitted";
  try {
    commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
  } catch {}
  return { code: h.digest("hex").slice(0, 12), commit };
}

// One writer per results file: 'wx' fails if the file already exists.
export function resultsFile(name) {
  const path = `results/${name}-${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`;
  const fd = openSync(path, "wx");
  const st = stamp();
  const write = (obj) =>
    writeSync(fd, JSON.stringify({ ...obj, stamp: st.code, commit: st.commit, node: process.version, at: new Date().toISOString() }) + "\n");
  // A run that dies leaves a record saying so, instead of a short file that looks complete.
  let closed = false;
  let lastError = null;
  process.on("uncaughtExceptionMonitor", (e) => (lastError = String(e?.stack ?? e).slice(0, 2000)));
  process.on("exit", (code) => {
    if (!closed) write({ type: "error", exitCode: code, error: lastError });
  });
  return {
    path,
    write,
    close: () => {
      write({ type: "done" });
      closed = true;
      closeSync(fd);
    },
  };
}

// Run a CLI command, time it, keep its output. Secrets come from the env, never argv.
export function sh(cmd, args, env = {}, opts = {}) {
  const t = now();
  const r = spawnSync(cmd, args, { encoding: "utf8", env: { ...process.env, ...env }, maxBuffer: 64 << 20, ...opts });
  const ms = now() - t;
  if (r.status !== 0 && !opts.allowFail) {
    throw new Error(`${cmd} ${args.join(" ")} exited ${r.status}\n${r.stdout}\n${r.stderr}`);
  }
  return { ms, stdout: r.stdout, stderr: r.stderr, status: r.status };
}

// Seeded bytes (mulberry32), so every run uploads the same file.
export function seededBytes(n, seed = 2027) {
  let a = seed >>> 0;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    out[i] = ((t ^ (t >>> 14)) >>> 0) & 0xff;
  }
  return out;
}

export const sha256 = (b) => createHash("sha256").update(b).digest("hex");

// Retry a check until it passes or the deadline hits. Returns the attempts it took.
export async function until(fn, { timeoutMs = 300000, everyMs = 1000 } = {}) {
  const t = now();
  let attempts = 0;
  let last;
  while (now() - t < timeoutMs) {
    attempts++;
    try {
      const v = await fn();
      if (v) return { value: v, attempts, ms: now() - t };
    } catch (e) {
      last = e;
    }
    await sleep(everyMs);
  }
  throw new Error(`timed out after ${attempts} attempts: ${last?.message ?? "condition false"}`);
}
