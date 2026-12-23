-- Serialize slot allocation only for the target app. The subsequent statement
-- gets a fresh READ COMMITTED snapshot after acquiring the destination lock.
create function relay.claim(target uuid)
returns table(token uuid, event_id uuid, endpoint text, raw_body bytea, headers jsonb)
language plpgsql set search_path = '' as $$
declare
  slots integer;
  url text;
begin
  select d.max_concurrency, d.endpoint into slots, url
  from relay.destinations d where d.id = target for update skip locked;
  if not found then return; end if;

  slots := slots - (select count(*) from relay.deliveries d
                     where d.destination_id = target and d.status = 'processing');
  if slots <= 0 then return; end if;

  return query
  with due as (
    select d.id from relay.deliveries d
    where d.destination_id = target and d.status in ('pending','retrying')
      and d.next_attempt_at <= now()
    order by d.next_attempt_at, d.id limit least(slots, 5)
    for update skip locked
  ), claimed as (
    update relay.deliveries d set status='processing', next_attempt_at=null,
      claimed_at=clock_timestamp(), claim_token=gen_random_uuid(), updated_at=clock_timestamp()
    from due where d.id=due.id returning d.id,d.event_id,d.claim_token
  ), logged as (
    insert into relay.attempts(id,delivery_id,endpoint)
    select c.claim_token,c.id,url from claimed c returning id
  )
  select l.id,e.id,url,e.raw_body,e.headers from logged l
  join claimed c on c.claim_token=l.id join relay.events e on e.id=c.event_id;
end $$;

-- A timeout can mean the receiver committed before the socket closed.
-- Only the current token may complete a delivery.
create function relay.finish(token uuid, code integer, elapsed integer, excerpt text, failure text)
returns boolean language plpgsql set search_path = '' as $$
declare
  job relay.deliveries%rowtype;
  succeeded boolean := coalesce(code between 200 and 299,false);
  retry_limit integer;
  outcome text;
begin
  select * into job from relay.deliveries where claim_token=token for update;
  if not found then return false; end if;

  update relay.attempts set finished_at=clock_timestamp(),http_status=code,
    latency_ms=elapsed,response_excerpt=excerpt,error_kind=failure
    where id=token and delivery_id=job.id and finished_at is null;
  if not found then raise exception 'Missing active attempt'; end if;

  -- Short demo cycle. Nine retries for external apps span about 43 minutes.
  select case when mock_mode is null then 9 else 3 end into retry_limit
    from relay.destinations where id=job.destination_id;
  outcome := case when succeeded then 'delivered'
    when job.failures_since_replay >= retry_limit then 'dead' else 'retrying' end;
  update relay.deliveries set status=outcome, claimed_at=null, claim_token=null,
    updated_at=clock_timestamp(),
    failures_since_replay=job.failures_since_replay + (not succeeded)::int,
    next_attempt_at=case when outcome='retrying' then
      clock_timestamp() + interval '5 seconds' * power(2,job.failures_since_replay) end
    where id=job.id;
  return true;
end $$;

create function relay.reap() returns integer language sql set search_path = '' as $$
  with stale as (
    select id,claim_token from relay.deliveries
    where status='processing' and claimed_at < clock_timestamp()-interval '30 seconds'
    for update skip locked
  ), abandoned as (
    update relay.attempts a set finished_at=clock_timestamp(),error_kind='abandoned'
    from stale s where a.id=s.claim_token and a.finished_at is null returning a.delivery_id
  ), recovered as (
    update relay.deliveries d set status='retrying', claimed_at=null,claim_token=null,
      updated_at=clock_timestamp(),next_attempt_at=clock_timestamp()
    from abandoned a where d.id=a.delivery_id returning d.id
  ) select count(*)::integer from recovered;
$$;

create view relay.ready_destinations as
select t.id from relay.destinations t
where exists (select 1 from relay.deliveries d where d.destination_id=t.id
  and d.status in ('pending','retrying') and next_attempt_at<=now())
and t.max_concurrency > (select count(*) from relay.deliveries d
  where d.destination_id=t.id and status='processing');

revoke execute on all functions in schema relay from public, anon, authenticated;
