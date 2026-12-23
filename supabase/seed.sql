insert into relay.sources (slug) values ('stripe'), ('shopify'), ('github')
on conflict (slug) do nothing;

insert into relay.destinations (name, endpoint, mock_mode)
values ('Orders','/mock/orders','healthy'), ('Analytics','/mock/analytics','healthy')
on conflict (endpoint) do nothing;

insert into relay.routes (source_id, destination_id)
select s.id, d.id from relay.sources s cross join relay.destinations d
where s.slug in ('stripe','shopify','github')
  and d.endpoint in ('/mock/orders','/mock/analytics')
on conflict do nothing;
