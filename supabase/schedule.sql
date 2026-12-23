-- Hosted setup only. Enable pg_cron, pg_net and Vault first.
-- Store xray_worker_url and xray_worker_secret in Vault before scheduling.
create or replace function relay.tick() returns void language plpgsql
set search_path = '' as $$
declare
  target uuid;
  worker_url text;
  secret text;
begin
  perform relay.reap();
  for target in select id from relay.ready_destinations loop
    if worker_url is null then
      select decrypted_secret into worker_url from vault.decrypted_secrets where name='xray_worker_url';
      select decrypted_secret into secret from vault.decrypted_secrets where name='xray_worker_secret';
      if worker_url is null or secret is null then
        raise warning 'Missing XRay Vault configuration';
        return;
      end if;
    end if;
    perform net.http_post(url:=worker_url,
      headers:=jsonb_build_object('Content-Type','application/json','x-worker-secret',secret),
      body:=jsonb_build_object('destination_id',target),timeout_milliseconds:=15000);
  end loop;
end $$;
revoke execute on function relay.tick() from public, anon, authenticated;

select cron.schedule('xray-delivery','5 seconds','select relay.tick()');
select cron.schedule('xray-history','17 3 * * *',$job$
  delete from cron.job_run_details where jobid in
    (select jobid from cron.job where jobname in ('xray-delivery','xray-history'))
    and end_time < now() - interval '1 day'
$job$);
