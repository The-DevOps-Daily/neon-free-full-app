// The app's API and its background job in one function.
//   GET  /stats  a public page's data: one query, plus timings
//   POST /cron   called by the schedule trigger
// Each response says how old the isolate is, so a cold start is visible.
import { Pool } from "pg";

const bootedAt = Date.now();
let served = 0;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });

async function timedCount() {
  const t = performance.now();
  const { rows } = await pool.query("select count(*)::int as n from notes");
  return { n: rows[0].n, dbMs: performance.now() - t };
}

export default {
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const receivedAt = new Date();
    const isolateAgeMs = Date.now() - bootedAt;
    served++;

    if (req.method === "GET" && url.pathname === "/stats") {
      const { n, dbMs } = await timedCount();
      return Response.json({ notes: n, dbMs, isolateAgeMs, served });
    }

    if (req.method === "POST" && url.pathname === "/cron") {
      // Neon strips client-sent X-Neon-* headers, so this header means the trigger sent it.
      const id = req.headers.get("x-neon-trigger-invocation-id");
      if (!id) return new Response("unauthorized", { status: 401 });
      const body = await req.json();
      const { dbMs } = await timedCount();
      await pool.query(
        `insert into cron_runs (invocation_id, scheduled_at, received_at, db_ms, isolate_age_ms, served)
         values ($1, $2, $3, $4, $5, $6) on conflict (invocation_id) do nothing`,
        [id, body.data.scheduled_at, receivedAt.toISOString(), dbMs, isolateAgeMs, served],
      );
      return Response.json({ ok: true });
    }

    return new Response("not found", { status: 404 });
  },
};
