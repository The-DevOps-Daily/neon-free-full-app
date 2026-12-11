// Delete the project made by 01-setup.mjs (the web branch goes with it).
import { readFileSync, rmSync } from "node:fs";
import { loadEnv, need } from "./lib/env.mjs";
import { neonApi } from "./lib/neonapi.mjs";

const api = neonApi(need(loadEnv(".secrets.env"), "NEON_API_KEY"));
const { projects } = JSON.parse(readFileSync(".state/state.json", "utf8"));
await api("DELETE", `/projects/${projects.cron.projectId}`);
rmSync(".state", { recursive: true, force: true });
console.log(`deleted ${projects.cron.projectId}`);
