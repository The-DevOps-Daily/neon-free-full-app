# neon-free-full-app

A full app backend on one Neon Free project, and what a scheduled job costs it.
Companion repo for the DevOps Daily post
[Best Free Plans to Build a Full App in 2027](https://devops-daily.com/posts/best-free-plans-full-app-2027).

`neon.ts` declares the backend: Lakebase Postgres, Managed Better Auth, an
Object Storage bucket, one function (`functions/app.ts`) and a schedule trigger
that calls the function's `/cron` route. The scripts deploy it with the Free
plan's compute settings (0.25 to 2 CU, scale to zero after 5 minutes) and
measure two things:

1. **Cron:** with the trigger as the only traffic, how long each run keeps the
   Postgres compute awake (polled through the Neon API every 5 seconds), and
   how late each delivery arrives.
2. **Web:** on a child branch with its own compute and its own copy of the
   function, the first request after the compute has scaled to zero, then 5
   warm requests.

## Run it

```bash
npm ci
cp .env.example .secrets.env   # NEON_API_KEY and NEON_ORG_ID
node scripts/01-setup.mjs      # project + deploy, trigger every 10 min (CRON env to change)
node scripts/02-web-branch.mjs # the web branch
node scripts/03-measure.mjs 72 # about 72 minutes
node scripts/04-report.mjs results/measure-<stamp>.jsonl results/after-<stamp>.jsonl
node scripts/05-after.mjs <start time, ISO>  # cron log, counters, compute operations (run before 04)
node scripts/99-cleanup.mjs    # deletes the project
```

Node.js 20.19 or newer. Keys are read from `.secrets.env`, never from the
command line. Each result line carries a hash of the code files that produced it (`stamp`) and the commit. Before publishing we rewrote the history once to redact a local path from the setup error record, so the `commit` values in `results/` are the old hashes: `58fc3c1` is now `c3598c2`, and `a837394` is `b26d72d`.

## Notes

- Our Neon organization is on a paid plan, so the runs use the Free plan's
  compute settings, not a Free account.
- The setup file in `results/` ends with an error record: our organization hit
  its project cap when the first version of the script tried to create a second
  project. That is why the web app is a child branch of the same project.
- Our run (11 December 2026, `results/`) stopped one cycle early: the 7th web
  request (12:00:37 UTC) timed out after 30 seconds, and the script did not yet
  catch that (it does now). The project's operations list shows that compute
  start took 117 seconds; every other start took 0 to 3 seconds. Two manual
  requests during that window also failed (no response in 40 s, then HTTP 502
  after 35 s), and the next one answered in 2.1 s. `05-after.mjs` collected the
  trigger log and the operations after that.
- One session, one region (AWS eu-central-1), from a client about 45 ms of
  round trip away. Your numbers will differ.

## License

MIT
