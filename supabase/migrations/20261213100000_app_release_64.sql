insert into public.app_releases (build, version, released_at, summary, items) values
  (64, '1.0', '2026-12-13',
   'Chat projekta privremeno isključen; vidi se tko je i kako zatvorio stavku.',
   array[
     'Chat projekta je privremeno isključen: kartica "Chat" se trenutno ne prikazuje. Poruke nisu obrisane i vratit će se kad se chat ponovno uključi. Razgovori uz ideje, bugove i zadatke rade normalno.',
     'Na zatvorenim idejama, bugovima i zadacima sad se vidi tko ih je riješio ili odbio i kada, a pri zatvaranju se može upisati kratka bilješka "kako je riješeno" ili "zašto je odbijeno".'
   ])
on conflict (build) do nothing;
