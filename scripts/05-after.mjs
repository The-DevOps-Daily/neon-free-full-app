// After a measure run: the trigger's own log (cron_runs), both branches'
// compute counters, and the project's compute operations since a time.
// Use it when 03-measure.mjs did not reach its end (it records an error line).
//
//   node scripts/05-after.mjs 2026-12-11T10:50:00Z
import pg from "pg";
import { readFileSync } from "node:fs";
import { loadEnv, need } from "./lib/env.mjs";
import { neonApi } from "./lib/neonapi.mjs";
import { resultsFile } from "./lib/run.mjs";

const since = process.argv[2];
const api = neonApi(need(loadEnv(".secrets.env"), "NEON_API_KEY"));
const { projects } = JSON.parse(readFileSync(".state/state.json", "utf8"));
const out = resultsFile("after");
for (const [name, p] of Object.entries(projects)) {
  const { branch } = await api("GET", `/projects/${p.projectId}/branches/${p.branchId}`);
  out.write({ type: "counters", name, when: "after", active_time_seconds: branch.active_time_seconds, compute_time_seconds: branch.compute_time_seconds, branchUpdatedAt: branch.updated_at });
}
const { operations } = await api("GET", `/projects/${projects.cron.projectId}/operations?limit=100`);
const name = Object.fromEntries(Object.entries(projects).map(([n, p]) => [p.endpointId, n]));
for (const o of operations.filter((o) => o.created_at >= since).reverse())
  out.write({ type: "operation", name: name[o.endpoint_id] ?? o.endpoint_id, action: o.action, status: o.status, created_at: o.created_at, updated_at: o.updated_at, seconds: (new Date(o.updated_at) - new Date(o.created_at)) / 1000 });
const c = new pg.Client({ connectionString: need(loadEnv(".state/cron.env"), "DATABASE_URL_UNPOOLED") });
await c.connect();
const { rows } = await c.query("select * from cron_runs order by scheduled_at");
await c.end();
for (const r of rows) out.write({ type: "cron-run", ...r, delayMs: new Date(r.received_at) - new Date(r.scheduled_at) });
out.close();
console.log(`${rows.length} cron runs; wrote ${out.path}`);
