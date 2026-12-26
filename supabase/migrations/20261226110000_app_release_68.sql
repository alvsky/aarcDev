insert into public.app_releases (build, version, released_at, summary, items) values
  (68, '1.0', '2026-12-26',
   'Više slika u jednoj poruci.',
   array[
     'Slike poslane odjednom sad stižu kao jedna poruka, jedna do druge, s jednom obavijesti i jednom nepročitanom.'
   ])
on conflict (build) do nothing;
