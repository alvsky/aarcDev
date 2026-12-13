insert into public.app_releases (build, version, released_at, summary, items) values
  (64, '1.0', '2026-12-13',
   'Chat je privremeno isključen.',
   array[
     'Chat je privremeno isključen: kartica "Chat" i razgovori uz ideje, bugove i zadatke trenutno se ne mogu otvoriti. Poruke nisu obrisane i vratit će se kad se chat ponovno uključi.'
   ])
on conflict (build) do nothing;
