-- Run once as the project owner after migrations. Use the project's own
-- public function origin. The secret never leaves Vault in query results.
create extension if not exists pg_cron;
create extension if not exists pg_net;
create extension if not exists supabase_vault;

do $$
begin
 if not exists(select 1 from vault.secrets where name='xray_worker_url') then
   perform vault.create_secret('https://gjjkavzhjabvpmbawucm.supabase.co/functions/v1/worker','xray_worker_url');
 end if;
 if not exists(select 1 from vault.secrets where name='xray_worker_secret') then
   perform vault.create_secret(gen_random_uuid()::text || gen_random_uuid()::text,'xray_worker_secret');
 end if;
end $$;
