-- A probe owns a normal processing slot, but must never enter automatic retries.
alter table relay.attempts add column canary boolean not null default false;

create function relay.claim_canary(selection jsonb)
returns table(token uuid, event_id uuid, endpoint text, raw_body bytea, headers jsonb)
language plpgsql set search_path = '' as $$
declare
  target relay.destinations%rowtype;
  oldest relay.deliveries%rowtype;
  ticket uuid := gen_random_uuid();
begin
  -- Serialize slot allocation with relay.claim, without holding locks during HTTP.
  select t.* into target from relay.destinations t
  join relay.deliveries d on d.destination_id=t.id
  where d.id=(selection->0->>'id')::uuid for update of t skip locked;
  if not found then return; end if;

  if jsonb_array_length(selection) not between 2 and 1000 or
    (select count(distinct d.id) from jsonb_to_recordset(selection) s(id uuid,version timestamptz)
      join relay.deliveries d on d.id=s.id and d.destination_id=target.id
      and d.status='dead' and d.updated_at=s.version)
      <> jsonb_array_length(selection) then return; end if;

  if (select count(*) >= target.max_concurrency or bool_or(a.canary)
      from relay.deliveries d left join relay.attempts a on a.id=d.claim_token
      where d.destination_id=target.id and d.status='processing')
    then return; end if;

  -- Never substitute a newer delivery if the displayed oldest row changed.
  select d.* into oldest from relay.deliveries d
    where d.destination_id=target.id and d.status='dead'
    order by d.updated_at,d.id limit 1;
  if not found or not exists (
    select from jsonb_to_recordset(selection) s(id uuid,version timestamptz)
    where s.id=oldest.id and s.version=oldest.updated_at
  ) then return; end if;

  update relay.deliveries set status='processing',claimed_at=clock_timestamp(),
      claim_token=ticket,updated_at=clock_timestamp()
    where id=oldest.id and status='dead' and updated_at=oldest.updated_at;
  if not found then return; end if;
  insert into relay.attempts(id,delivery_id,endpoint,canary)
    values(ticket,oldest.id,target.endpoint,true);
  return query select ticket,e.id,target.endpoint,e.raw_body,e.headers
    from relay.events e where e.id=oldest.event_id;
end $$;

-- Persist the response and open the gate in the same transaction. A stale
-- response (including a late 2xx after reaping) cannot release any work.
create function relay.finish_canary(ticket uuid, result jsonb, selection jsonb)
returns table(id uuid) language plpgsql set search_path = '' as $$
declare
  probe relay.deliveries%rowtype;
  code integer := (result->>'code')::integer;
begin
  select d.* into probe from relay.deliveries d
    join relay.attempts a on a.id=d.claim_token
    where a.id=ticket and a.canary for update of d;
  if not found then return; end if;

  if not relay.finish(ticket,code,(result->>'elapsed')::integer,
      result->>'excerpt',result->>'failure') then return; end if;
  if code is null or code not between 200 and 299 then
    -- Even if the receiver's retry policy changed, this attempt is final.
    update relay.deliveries d set status='dead',next_attempt_at=null where d.id=probe.id;
    return;
  end if;

  return query select probe.id;
  return query
    update relay.deliveries d set status='retrying',next_attempt_at=now(),
      failures_since_replay=0,updated_at=clock_timestamp()
    from jsonb_to_recordset(selection) s(id uuid,version timestamptz)
    where d.id=s.id and d.destination_id=probe.destination_id
      and d.status='dead' and d.updated_at=s.version
    returning d.id;
end $$;

create or replace function relay.reap() returns integer language sql set search_path = '' as $$
  with stale as (
    select id,claim_token from relay.deliveries
    where status='processing' and claimed_at < clock_timestamp()-interval '30 seconds'
    for update skip locked
  ), abandoned as (
    update relay.attempts a set finished_at=clock_timestamp(),error_kind='abandoned'
    from stale s where a.id=s.claim_token and a.finished_at is null returning a.delivery_id,a.canary
  ), recovered as (
    update relay.deliveries d set status=case when a.canary then 'dead' else 'retrying' end,
      claimed_at=null,claim_token=null,updated_at=clock_timestamp(),
      next_attempt_at=case when not a.canary then clock_timestamp() end
    from abandoned a where d.id=a.delivery_id returning d.id
  ) select count(*)::integer from recovered;
$$;

revoke execute on function relay.claim_canary(jsonb),relay.finish_canary(uuid,jsonb,jsonb)
from public,anon,authenticated;
