-- One statement snapshots the source and routes, writes the bytes, and queues
-- delivery. A failed insert aborts the entire call, including the event row.
create function relay.ingest(
  source_slug text, body bytea, metadata jsonb, kind text, order_ref text
) returns table (event_id uuid, delivery_count integer)
language sql security invoker set search_path = '' as $$
  with source as (
    select id from relay.sources where slug = source_slug and enabled
  ), targets as (
    select r.source_id, r.destination_id from relay.routes r
    join source s on s.id = r.source_id where r.enabled
  ), saved as (
    insert into relay.events (source_id, raw_body, headers, event_type, order_id)
    select id, body, metadata, kind, order_ref from source
    where exists (select 1 from targets)
    returning id
  ), queued as (
    insert into relay.deliveries (event_id, destination_id)
    select saved.id, targets.destination_id from saved cross join targets
    returning id
  )
  select (select id from saved), (select count(*)::integer from queued)
  where exists (select 1 from source);
$$;
revoke all on function relay.ingest(text,bytea,jsonb,text,text) from public, anon, authenticated;
