insert into public.app_releases (build, version, released_at, summary, items) values
  (62, '1.0', '2026-12-02',
   'Kopiranje i uređivanje poruka, tiše obavijesti, popravci pozivnica i pokretanja na iPhoneu.',
   array[
     'Poruke se sad mogu kopirati: dugi pritisak (ili desni klik) → "Kopiraj" za cijelu poruku, ili "Odaberi tekst" za samo dio.',
     'Uređivanje poruke otvara se u većem prozoru, pa se i duge poruke lako uređuju; Enter sad dodaje novi red, a sprema se gumbom.',
     'Obavijesti o novim porukama u chatu su tiše: na iPhoneu se samo poveća broj na ikoni, bez zvuka i bannera. Nove ideje, bugovi i zadaci i dalje stižu s obaviješću.',
     'Pozivnice u organizaciju sad rade i kad treba potvrditi e-mail: nakon potvrde i prijave pozvana osoba automatski ulazi u organizaciju. Link pozivnice kopiran iz aplikacije sad je ispravan.',
     'U popisu članova projekta vidi se stvarna uloga u organizaciji (npr. admin ili gost).',
     'Nova reakcija: 😎.',
     'Popravljena čitljivost u tamnoj temi: citirana poruka pri odgovaranju i gumb "Odustani" u dijalozima; logo na stranici "O aplikaciji" vidi se i u svijetloj temi.',
     'iPhone: popravljen pad aplikacije pri pokretanju na iOS-u 27, a umjesto praznog bijelog ekrana pri pokretanju sad se prikazuje ekran za učitavanje s gumbom za ponovno učitavanje.'
   ])
on conflict (build) do nothing;
