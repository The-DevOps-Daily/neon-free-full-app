// The org has a project cap, so the "web" app is a child branch of the cron
// project: its own compute (Free plan settings) and its own copy of the function.
// Inherited triggers start disabled on a child branch, so it gets no cron traffic.
import { readFileSync, writeFileSync } from "node:fs";
import { loadEnv, need } from "./lib/env.mjs";
import { neonApi, waitOps } from "./lib/neonapi.mjs";
import { resultsFile, now, until, fetchT } from "./lib/run.mjs";

const secrets = loadEnv(".secrets.env");
const api = neonApi(need(secrets, "NEON_API_KEY"));
const state = JSON.parse(readFileSync(".state/state.json", "utf8"));
const cron = state.projects.cron;
const out = resultsFile("setup-web");
const t0 = now();
const { branch, endpoints } = await api("POST", `/projects/${cron.projectId}/branches`, {
  branch: { name: "web", parent_id: cron.branchId },
  endpoints: [{ type: "read_write", autoscaling_limit_min_cu: 0.25, autoscaling_limit_max_cu: 2, suspend_timeout_seconds: 300 }],
});
await waitOps(api, cron.projectId);
const fn = cron.fn.replace(cron.branchId, branch.id);
const r = await until(async () => {
  const res = await fetchT(`${fn}/stats`);
  return res.ok ? res.json() : null;
}, { timeoutMs: 180000, everyMs: 2000 });
const { triggers } = await api("GET", `/projects/${cron.projectId}/branches/${branch.id}/triggers`).catch((e) => ({ triggers: String(e) }));
state.projects.web = { projectId: cron.projectId, endpointId: endpoints[0].id, branchId: branch.id, fn };
writeFileSync(".state/state.json", JSON.stringify(state, null, 2) + "\n");
out.write({ type: "setup-web", branchId: branch.id, ms: Math.round(now() - t0), firstStats: r.value, attempts: r.attempts, triggers });
out.close();
console.log(JSON.stringify({ branch: branch.id, fn, first: r.value, attempts: r.attempts, triggers }, null, 1));
