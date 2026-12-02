insert into public.app_releases (build, version, released_at, summary, items) values
  (63, '1.0', '2026-12-02',
   'Popravljeno zapinjanje na bijelom ekranu pri povratku u aplikaciju na iPhoneu.',
   array[
     'iPhone: popravljeno zapinjanje pri povratku u aplikaciju nakon dužeg vremena — aplikacija je znala ostati na bijelom ekranu ili na "Učitavanje…" dok se ne bi ugasila i ponovno pokrenula.'
   ])
on conflict (build) do nothing;
