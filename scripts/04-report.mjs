// Summarize a measure-*.jsonl file: how long each trigger run kept the cron
// compute awake, the trigger delivery delay, and the web app's first request
// after the compute had scaled to zero.
//
//   node scripts/04-report.mjs results/measure-<stamp>.jsonl [results/after-<stamp>.jsonl]
import { readFileSync } from "node:fs";

const rows = process.argv.slice(2).flatMap((f) => readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l)));
const med = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

// Awake intervals per compute, from the state changes (polled every 5 s).
function intervals(name) {
  const st = rows.filter((r) => r.type === "state" && r.name === name);
  const out = [];
  let start = null;
  for (const r of st) {
    if (r.state === "active" && start === null) start = new Date(r.t);
    if (r.state === "idle" && start !== null) {
      out.push({ from: start.toISOString(), seconds: (new Date(r.t) - start) / 1000 });
      start = null;
    }
  }
  return out;
}

const cronAwake = intervals("cron");
const runs = rows.filter((r) => r.type === "cron-run");
console.log("cron runs (trigger deliveries):");
for (const r of runs)
  console.log(`  ${r.scheduled_at}  delay ${r.delayMs} ms  db ${Math.round(r.db_ms)} ms  isolate ${r.isolate_age_ms} ms old`);
console.log("cron compute awake intervals (s):", cronAwake.map((i) => `${i.from.slice(11, 19)} ${i.seconds}`).join(", "));
// The first interval starts during setup, before the trigger, so it is left out.
const perRun = cronAwake.filter((i) => runs.some((r) => Math.abs(new Date(i.from) - new Date(r.scheduled_at)) < 60000)).map((i) => i.seconds);
if (perRun.length) console.log(`  per trigger run: median ${med(perRun)} s, min ${Math.min(...perRun)}, max ${Math.max(...perRun)} (n=${perRun.length})`);

const first = rows.filter((r) => r.type === "web-first");
const warm = rows.filter((r) => r.type === "web-warm");
console.log("web, first request after idle:");
for (const r of first) console.log(`  cycle ${r.cycle}: compute ${r.computeBefore}, ${r.clientMs} ms total, db ${Math.round(r.dbMs)} ms, isolate ${r.isolateAgeMs} ms old`);
const cold = first.filter((r) => r.computeBefore === "idle");
if (cold.length) console.log(`  median ${med(cold.map((r) => r.clientMs))} ms total, db ${Math.round(med(cold.map((r) => r.dbMs)))} ms (n=${cold.length})`);
console.log(`web, warm: median ${med(warm.map((r) => r.clientMs))} ms total, db ${med(warm.map((r) => r.dbMs)).toFixed(1)} ms (n=${warm.length})`);
for (const c of rows.filter((r) => r.type === "counters")) console.log(`counters ${c.name} ${c.when}: active ${c.active_time_seconds} s, compute ${c.compute_time_seconds} s`);
