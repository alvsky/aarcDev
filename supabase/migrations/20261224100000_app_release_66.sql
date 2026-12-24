-- Buildovi 64 i 65 arhivirani su bez vlastitog unosa za korisnike; isti popis
-- promjena objavljuje se kao build 66. Redak 64 se uklanja (migracija
-- 20261213100000 ostaje u repou jer je možda već primijenjena).
delete from public.app_releases where build = 64;

insert into public.app_releases (build, version, released_at, summary, items) values
  (66, '1.0', '2026-12-24',
   'Chat projekta privremeno isključen; vidi se tko je i kako zatvorio stavku; popravljeni razgovori uz stavke.',
   array[
     'Chat projekta je privremeno isključen: kartica "Chat" se trenutno ne prikazuje. Poruke nisu obrisane i vratit će se kad se chat ponovno uključi. Razgovori uz ideje, bugove i zadatke rade normalno.',
     'Projekt se sad otvara na TODO ploči.',
     'Na zatvorenim idejama, bugovima i zadacima sad se vidi tko ih je riješio ili odbio i kada, a pri zatvaranju se može upisati kratka bilješka "kako je riješeno" ili "zašto je odbijeno".',
     'Razgovori uz ideje, bugove i zadatke sad se otvaraju na zadnjoj poruci i osvježavaju se nakon povratka u aplikaciju — nove poruke više ne izostaju dok se razgovor ne zatvori i ponovno otvori.'
   ])
on conflict (build) do nothing;
