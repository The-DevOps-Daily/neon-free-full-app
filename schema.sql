create table if not exists notes (
  id bigint generated always as identity primary key,
  title text not null,
  created_at timestamptz not null default now()
);
insert into notes (title) select 'note ' || g from generate_series(1, 1000) g;

-- One row per trigger delivery; invocation_id is stable across retries.
create table if not exists cron_runs (
  invocation_id text primary key,
  scheduled_at timestamptz not null,
  received_at timestamptz not null,
  db_ms real not null,
  isolate_age_ms bigint not null,
  served int not null
);
