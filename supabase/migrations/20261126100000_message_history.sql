-- Arhiva izbrisanog i izmijenjenog sadržaja poruka — za administratora, ne za
-- aplikaciju. Okidači na messages prije svake promjene sadržaja spreme STARU
-- verziju retka:
--   'delete' — korisnik je obrisao poruku (DELETE; uključuje i kaskadno
--              brisanje kad se obriše projekt/račun)
--   'edit'   — korisnik je uredio poruku (stari tekst)
--   'purge'  — nestajuća poruka ispražnjena nakon što su je svi pročitali
--              (purge-message postavi body = '' i deleted_at)
--
-- Vidljivost: RLS uključen BEZ ijedne politike i bez grantova za anon/
-- authenticated — iz aplikacije se ne može ni čitati ni pisati. Vidi se samo
-- u Supabase dashboardu (postgres / service_role). Nije u realtime publikaciji.
--
-- Prilozi: sprema se samo putanja. Datoteka u Storageu se pri brisanju/purgeu
-- i dalje briše (chatStore.deleteMessage, purge-message), pa putanja u arhivi
-- više ne vodi nikamo — čuva se tekst, ne slika.
--
-- ⚠️ Privatnost: korisnik koji obriše poruku očekuje da je nema. Prije javne
-- distribucije ovo treba navesti u pravilima privatnosti (PrivacyPage) i
-- odlučiti rok čuvanja (npr. pg_cron brisanje starijeg od 30 dana).
create table if not exists public.message_history (
  id                 uuid primary key default gen_random_uuid(),
  -- Bez FK: izvorna poruka nakon 'delete' više ne postoji.
  message_id         uuid not null,
  event              text not null check (event in ('delete', 'edit', 'purge')),
  project_id         uuid,
  item_id            uuid,
  channel            text,
  author_id          uuid,
  body               text,
  attachment_url     text,
  attachment_name    text,
  destroy_after_read boolean,
  message_created_at timestamptz,
  -- Tko je napravio promjenu: auth.uid() pozivatelja; null kad je to
  -- poslužitelj (purge-message preko service_role, kaskadno brisanje).
  changed_by         uuid,
  changed_at         timestamptz not null default now(),
  -- Cijeli stari redak, za stupce koje gore nismo izdvojili.
  old_row            jsonb not null
);

create index if not exists message_history_message_idx on public.message_history (message_id);
create index if not exists message_history_changed_at_idx on public.message_history (changed_at desc);

alter table public.message_history enable row level security;
revoke all on public.message_history from anon, authenticated;
grant all on public.message_history to service_role;

create or replace function public.archive_message_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event text;
begin
  if tg_op = 'DELETE' then
    v_event := 'delete';
  else
    -- Arhivira se samo promjena SADRŽAJA; ostala ažuriranja (npr. reply_to_id)
    -- ne zanimaju arhivu.
    if old.body is not distinct from new.body
       and old.attachment_url is not distinct from new.attachment_url then
      return new;
    end if;
    -- Već ispražnjen redak nema što arhivirati.
    if coalesce(old.body, '') = '' and old.attachment_url is null then
      return new;
    end if;
    v_event := case
      when old.deleted_at is null and new.deleted_at is not null then 'purge'
      else 'edit'
    end;
  end if;

  insert into message_history (
    message_id, event, project_id, item_id, channel, author_id, body,
    attachment_url, attachment_name, destroy_after_read, message_created_at,
    changed_by, old_row
  ) values (
    old.id, v_event, old.project_id, old.item_id, old.channel, old.author_id, old.body,
    old.attachment_url, old.attachment_name, old.destroy_after_read, old.created_at,
    auth.uid(), to_jsonb(old)
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$$;

revoke all on function public.archive_message_change() from public, anon, authenticated;

drop trigger if exists archive_message_delete on public.messages;
create trigger archive_message_delete
  before delete on public.messages
  for each row execute function public.archive_message_change();

drop trigger if exists archive_message_update on public.messages;
create trigger archive_message_update
  before update on public.messages
  for each row execute function public.archive_message_change();
