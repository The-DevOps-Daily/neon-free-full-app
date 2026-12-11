// Two Neon projects with the Free plan's compute settings, each deployed as
// the full backend in neon.ts (Postgres, Managed Better Auth, a bucket, one function):
//   cron: with a schedule trigger (CRON, default every 10 minutes) and no other traffic
//   web:  no trigger, used for first-request-after-idle timings
// Credentials go to .state/ (gitignored); ids to .state/state.json.
//
//   node scripts/01-setup.mjs
import pg from "pg";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { loadEnv, need } from "./lib/env.mjs";
import { neonApi, waitOps } from "./lib/neonapi.mjs";
import { resultsFile, sh, now } from "./lib/run.mjs";

const CRON = process.env.CRON ?? "*/10 * * * *";
const secrets = loadEnv(".secrets.env");
const api = neonApi(need(secrets, "NEON_API_KEY"));
const cliEnv = { NEON_API_KEY: secrets.NEON_API_KEY };
const out = resultsFile("setup");
mkdirSync(".state", { recursive: true });

// The Free plan's compute settings: autoscaling 0.25 to 2 CU, suspend after 5 minutes.
const freeSettings = { autoscaling_limit_min_cu: 0.25, autoscaling_limit_max_cu: 2, suspend_timeout_seconds: 300 };
const state = { cron: CRON, projects: {} };

for (const name of ["cron", "web"]) {
  rmSync(".neon", { recursive: true, force: true });
  rmSync(".env.local", { force: true });
  const t0 = now();
  const { project, endpoints } = await api("POST", "/projects", {
    project: {
      name: `free-full-app-${name}`,
      region_id: "aws-eu-central-1",
      pg_version: 18,
      org_id: need(secrets, "NEON_ORG_ID"),
      default_endpoint_settings: freeSettings,
    },
  });
  await waitOps(api, project.id);
  sh("npx", ["neon", "link", "--project-id", project.id, "-y", "--no-config"], cliEnv);
  const deploy = sh("npx", ["neon", "deploy", "-y"], { ...cliEnv, ...(name === "cron" ? { CRON } : { CRON: "" }) });
  const env = loadEnv(".env.local");
  const c = new pg.Client({ connectionString: need(env, "DATABASE_URL_UNPOOLED") });
  await c.connect();
  await c.query(readFileSync("schema.sql", "utf8"));
  await c.end();
  renameSync(".env.local", `.state/${name}.env`);
  const fn = `https://${env.NEON_BRANCH_ID}-app${env.NEON_FUNCTION_HOST_SUFFIX}`;
  state.projects[name] = { projectId: project.id, endpointId: endpoints[0].id, branchId: env.NEON_BRANCH_ID, fn };
  out.write({
    type: "setup",
    name,
    projectId: project.id,
    ms: Math.round(now() - t0),
    deployOutput: deploy.stdout.split("\n").filter((l) => !/AWS_|nak_|nsk_|postgresql:|secret/i.test(l)).join("\n"),
  });
  console.log(`${name}: ${project.id} ready in ${Math.round(now() - t0)} ms, ${fn}`);
}
rmSync(".neon", { recursive: true, force: true });
writeFileSync(".state/state.json", JSON.stringify(state, null, 2) + "\n");
out.close();
console.log(`wrote ${out.path}`);
