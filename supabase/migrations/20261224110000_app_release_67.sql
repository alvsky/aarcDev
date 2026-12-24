insert into public.app_releases (build, version, released_at, summary, items) values
  (67, '1.0', '2026-12-24',
   'Chat ostaje na zadnjoj poruci i uz slike.',
   array[
     'Chat sad ostaje na zadnjoj poruci i kad se u razgovoru naknadno učitaju slike.'
   ])
on conflict (build) do nothing;
