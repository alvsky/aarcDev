-- Build 64: tekst ispravljen — popravak osvježavanja chatova pripada buildu 66,
-- ne 64 (migracija 20261213100000 je možda već upisala staru verziju retka).
insert into public.app_releases (build, version, released_at, summary, items) values
  (64, '1.0', '2026-12-17',
   'Chat projekta privremeno isključen; projekt se otvara na TODO ploči; vidi se tko je i kako zatvorio stavku.',
   array[
     'Chat projekta je privremeno isključen: kartica "Chat" se trenutno ne prikazuje. Poruke nisu obrisane i vratit će se kad se chat ponovno uključi. Razgovori uz ideje, bugove i zadatke rade normalno.',
     'Projekt se sad otvara na TODO ploči.',
     'Na zatvorenim idejama, bugovima i zadacima sad se vidi tko ih je riješio ili odbio i kada, a pri zatvaranju se može upisati kratka bilješka "kako je riješeno" ili "zašto je odbijeno".'
   ])
on conflict (build) do update
  set released_at = excluded.released_at,
      summary = excluded.summary,
      items = excluded.items;

insert into public.app_releases (build, version, released_at, summary, items) values
  (66, '1.0', '2026-12-24',
   'Popravljeno osvježavanje chatova.',
   array[
     'Popravljeno osvježavanje chatova: razgovori uz ideje, bugove i zadatke sad se otvaraju na zadnjoj poruci i osvježavaju se nakon povratka u aplikaciju.'
   ])
on conflict (build) do nothing;
