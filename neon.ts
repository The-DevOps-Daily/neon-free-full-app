import { defineConfig } from "@neon/config/v1";

// One Neon Free project as the whole backend: Lakebase Postgres (on by
// default), Managed Better Auth, a bucket for uploads, one function for the API
// and a schedule trigger for the background job. `neon deploy` provisions it all.
// CRON sets the trigger's schedule; without it the project gets no trigger.
const cron = process.env.CRON;

export default defineConfig({
  auth: true,
  buckets: { uploads: {} },
  functions: {
    app: { name: "app api", source: "./functions/app.ts" },
  },
  triggers: cron ? { job: { type: "schedule", function: "app", cron, functionPath: "/cron" } } : {},
});
