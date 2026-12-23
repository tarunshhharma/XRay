-- Keep payloads and delivery internals outside the public Data API.
-- Future public RPCs must explicitly grant execution to service_role only.
create schema relay;
revoke all on schema relay from public, anon, authenticated;

create table relay.sources (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  enabled boolean not null default true
);

create table relay.destinations (
  id uuid primary key default gen_random_uuid(),
  name text unique not null,
  endpoint text unique not null,
  mock_mode text check (mock_mode in ('healthy','down','slow')),
  max_concurrency integer not null default 5 check (max_concurrency > 0),
  check (case when mock_mode is null then endpoint ~ '^https://[^/]+'
              else endpoint in ('/mock/orders','/mock/analytics') end)
);

create table relay.routes (
  source_id uuid references relay.sources,
  destination_id uuid references relay.destinations,
  enabled boolean not null default true,
  primary key (source_id, destination_id)
);

create table relay.events (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references relay.sources,
  received_at timestamptz not null default now(),
  raw_body bytea not null,
  -- Store only allowlisted headers. Preserve binary payloads without parsing.
  headers jsonb not null default '{}' check (jsonb_typeof(headers) = 'object'),
  event_type text,
  order_id text
);
create index events_recent on relay.events (received_at desc, id desc);
create index events_order on relay.events (order_id) where order_id is not null;

create table relay.deliveries (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references relay.events,
  destination_id uuid not null references relay.destinations,
  unique (event_id, destination_id),
  status text not null default 'pending'
    check (status in ('pending','processing','retrying','delivered','dead')),
  next_attempt_at timestamptz default now(),
  claimed_at timestamptz,
  claim_token uuid unique,
  failures_since_replay integer not null default 0 check (failures_since_replay >= 0),
  updated_at timestamptz not null default now(),
  check ((status in ('pending','retrying')) = (next_attempt_at is not null)),
  check ((status = 'processing') = (claimed_at is not null)),
  check ((status = 'processing') = (claim_token is not null))
);
create index deliveries_due on relay.deliveries (destination_id, next_attempt_at, id)
  where status in ('pending','retrying');
create index deliveries_processing on relay.deliveries (destination_id, claimed_at)
  where status = 'processing';
create index deliveries_failed on relay.deliveries (destination_id, updated_at)
  where status = 'dead';

-- The attempt ID doubles as the claim token. Keep history across manual retries.
create table relay.attempts (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references relay.deliveries,
  endpoint text not null,
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  http_status integer check (http_status between 100 and 599),
  latency_ms integer check (latency_ms >= 0),
  response_excerpt text check (octet_length(response_excerpt) <= 4096),
  error_kind text check (error_kind in ('timeout','network','abandoned')),
  check (finished_at is null or finished_at >= started_at),
  check (case when finished_at is null then
    http_status is null and error_kind is null and latency_ms is null and response_excerpt is null
    else num_nonnulls(http_status,error_kind) = 1 and
      (latency_ms is not null or error_kind is not distinct from 'abandoned') end)
);
create unique index one_active_attempt on relay.attempts (delivery_id) where finished_at is null;
create index attempt_history on relay.attempts (delivery_id, started_at desc);

alter table relay.sources enable row level security;
alter table relay.destinations enable row level security;
alter table relay.routes enable row level security;
alter table relay.events enable row level security;
alter table relay.deliveries enable row level security;
alter table relay.attempts enable row level security;
