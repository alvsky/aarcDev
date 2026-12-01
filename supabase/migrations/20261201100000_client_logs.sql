-- Udaljena dijagnostika: aplikacija sama upisuje tijek pokretanja, JS greške i
-- povratke iz pozadine. Uvedeno zbog bijelog ekrana na iOS-u (2026-12-01) koji
-- se javlja na uređaju bez pristupa Xcode logovima.
--
-- Klijent smije samo UPISIVATI (anon i prijavljeni — greška se može dogoditi
-- i prije prijave). Čitanja iz aplikacije nema: nijedna SELECT politika, pa se
-- vidi samo u dashboardu (postgres / service_role).
create table if not exists public.client_logs (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id    uuid default auth.uid(),
  -- Nasumični id po pokretanju aplikacije — povezuje događaje istog pokretanja.
  session_id text,
  platform   text,
  event      text not null check (length(event) <= 64),
  route      text,
  details    jsonb check (details is null or length(details::text) <= 8000)
);

create index if not exists client_logs_created_at_idx on public.client_logs (created_at desc);

alter table public.client_logs enable row level security;
revoke all on public.client_logs from anon, authenticated;
grant insert on public.client_logs to anon, authenticated;
grant usage on sequence public.client_logs_id_seq to anon, authenticated;
grant all on public.client_logs to service_role;

-- Tuđi user_id se ne može podmetnuti; bez prijave je null.
create policy client_logs_insert on public.client_logs
  for insert to anon, authenticated
  with check (user_id is null or user_id = auth.uid());
