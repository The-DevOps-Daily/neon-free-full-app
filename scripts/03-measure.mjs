// The measurement, about an hour, both apps at once:
//   cron: the schedule trigger is the only traffic. We poll its compute's state
//         every 5 s to see how long each run keeps Postgres awake.
//   web:  every 10 minutes, one request to GET /stats after the compute has
//         scaled to zero (the first page view after a quiet stretch), then 5
//         warm requests 1 s apart.
// At the end, read the trigger's own log (cron_runs) and both branches'
// compute counters.
//
//   node scripts/03-measure.mjs [minutes=72]
import pg from "pg";
import { readFileSync } from "node:fs";
import { loadEnv, need } from "./lib/env.mjs";
import { neonApi } from "./lib/neonapi.mjs";
import { resultsFile, now, sleep, fetchT } from "./lib/run.mjs";

const minutes = Number(process.argv[2] ?? 72);
const secrets = loadEnv(".secrets.env");
const api = neonApi(need(secrets, "NEON_API_KEY"));
const state = JSON.parse(readFileSync(".state/state.json", "utf8"));
const { cron, web } = state.projects;
const out = resultsFile("measure");
out.write({ type: "plan", minutes, cron: state.cron, cycleSeconds: 600, pollSeconds: 5 });

async function counters(p) {
  const { branch } = await api("GET", `/projects/${p.projectId}/branches/${p.branchId}`);
  return { active_time_seconds: branch.active_time_seconds, compute_time_seconds: branch.compute_time_seconds, cpu_used_sec: branch.cpu_used_sec };
}
const epState = async (p) => (await api("GET", `/projects/${p.projectId}/endpoints/${p.endpointId}`)).endpoint.current_state;

for (const [name, p] of Object.entries({ cron, web })) out.write({ type: "counters", name, when: "start", ...(await counters(p)) });

const end = Date.now() + minutes * 60000;
const last = { cron: null, web: null };

// Poll both computes' states and log every change.
const poller = (async () => {
  while (Date.now() < end) {
    for (const [name, p] of Object.entries({ cron, web })) {
      try {
        const s = await epState(p);
        if (s !== last[name]) {
          out.write({ type: "state", name, state: s, t: new Date().toISOString() });
          last[name] = s;
        }
      } catch (e) {
        out.write({ type: "poll-error", name, error: String(e).slice(0, 300) });
      }
    }
    await sleep(5000);
  }
})();

async function stats() {
  const t = now();
  const r = await fetchT(`${web.fn}/stats`);
  const body = await r.json();
  return { status: r.status, clientMs: Math.round(now() - t), ...body };
}

// The web app: wait until its compute is idle, then the first request, then warm ones.
const webLoop = (async () => {
  let cycle = 0;
  // Start once the compute has scaled to zero after setup (at most 10 minutes).
  for (let i = 0; i < 120 && (await epState(web)) !== "idle"; i++) await sleep(5000);
  while (Date.now() < end - 120000) {
    cycle++;
    const before = await epState(web);
    // A request that fails or times out (30 s) is a result too: record it and go on.
    try {
      const first = await stats();
      out.write({ type: "web-first", cycle, computeBefore: before, ...first });
      for (let i = 0; i < 5; i++) {
        await sleep(1000);
        out.write({ type: "web-warm", cycle, i, ...(await stats()) });
      }
      console.log(`cycle ${cycle}: compute ${before}, first ${first.clientMs} ms (db ${Math.round(first.dbMs)} ms, isolate ${first.isolateAgeMs} ms old)`);
    } catch (e) {
      out.write({ type: "web-error", cycle, computeBefore: before, error: String(e).slice(0, 300) });
      console.log(`cycle ${cycle}: compute ${before}, FAILED ${e}`);
    }
    await sleep(600000);
  }
})();

await Promise.all([poller, webLoop]);

for (const [name, p] of Object.entries({ cron, web })) out.write({ type: "counters", name, when: "end", ...(await counters(p)) });

// The trigger's own log, written by the function on each delivery.
const env = loadEnv(".state/cron.env");
const c = new pg.Client({ connectionString: need(env, "DATABASE_URL_UNPOOLED") });
await c.connect();
const { rows } = await c.query("select * from cron_runs order by scheduled_at");
await c.end();
for (const r of rows) out.write({ type: "cron-run", ...r, delayMs: new Date(r.received_at) - new Date(r.scheduled_at) });
out.close();
console.log(`${rows.length} cron runs; wrote ${out.path}`);
