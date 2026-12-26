-- Više slika poslanih odjednom = jedna poruka. U bazi i dalje ostaje jedan
-- redak po slici (jedan prilog po retku); druga i svaka sljedeća slika nose
-- album_continuation = true. Takav redak se prikazuje uz prethodni, ne broji se
-- kao nepročitan i ne šalje push (push-on-message).

alter table public.messages
  add column album_continuation boolean not null default false;

-- Već poslane slike: nastavak je slika bez teksta i odgovora, od istog autora u
-- istom threadu, najviše minutu nakon prethodne slike.
with ordered as (
  select id, author_id, created_at, body, reply_to_id, attachment_url, destroy_after_read,
         lag(author_id) over w as prev_author,
         lag(created_at) over w as prev_created_at,
         lag(attachment_url) over w as prev_attachment,
         lag(destroy_after_read) over w as prev_destroy
    from public.messages
  window w as (partition by project_id, item_id, channel order by created_at)
)
update public.messages m
   set album_continuation = true
  from ordered o
 where m.id = o.id
   and o.attachment_url is not null
   and coalesce(o.body, '') = ''
   and o.reply_to_id is null
   and not o.destroy_after_read
   and o.prev_author = o.author_id
   and o.prev_attachment is not null
   and not o.prev_destroy
   and o.created_at - o.prev_created_at <= interval '60 seconds';

create or replace function public._unread_rows(p_user uuid)
returns table (project_id uuid, scope text, ref text, tab text, n integer)
language sql
stable
security definer
set search_path = public
as $$
  with prefs as (
    select p.id as project_id,
           coalesce(pm.notif_messages, true) as notif_messages,
           coalesce(pm.notif_ideas, true)    as notif_ideas,
           coalesce(pm.notif_bugs, true)     as notif_bugs,
           coalesce(pm.notif_tbi, true)      as notif_tbi
      from projects p
      join org_members om on om.org_id = p.org_id and om.user_id = p_user
      -- INNER: bez retka = ne pratiš, dakle bez obavijesti. Pristup se ovdje ne
      -- odlučuje — to radi can_access_project niže, odvojeno.
      join project_members pm
        on pm.project_id = p.id and pm.user_id = p_user
     where public.can_access_project(p.id, p_user)
       and coalesce(pm.badge_enabled, true)
  ),
  msgs as (
    select m.project_id, m.item_id, m.channel, count(*)::int as n
      from messages m
      join prefs pr on pr.project_id = m.project_id and pr.notif_messages
     where m.author_id is distinct from p_user
       and not m.album_continuation
       and not exists (
         select 1 from message_reads r
          where r.user_id = p_user
            and r.project_id = m.project_id
            and r.item_id is not distinct from m.item_id
            and r.channel  is not distinct from m.channel
            and r.last_read_at >= m.created_at
       )
     group by m.project_id, m.item_id, m.channel
  ),
  new_items as (
    select i.project_id,
           public.item_tab_new(i.kind, i.stage) as tab,
           count(*)::int as n
      from items i
      join prefs pr on pr.project_id = i.project_id
     where i.created_by is distinct from p_user
       and public.item_tab_new(i.kind, i.stage) is not null
       and case public.item_tab_new(i.kind, i.stage)
             when 'ideas' then pr.notif_ideas
             when 'bugs'  then pr.notif_bugs
             when 'tbi'   then pr.notif_tbi
             else false
           end
       and not exists (
         select 1 from item_user_state s
          where s.user_id = p_user and s.item_id = i.id and s.read_at is not null
       )
     group by i.project_id, public.item_tab_new(i.kind, i.stage)
  )
  select project_id, 'channel'::text, coalesce(channel, 'main'), null::text, n
    from msgs where item_id is null
  union all
  select m.project_id, 'thread'::text, m.item_id::text,
         public.item_tab_thread(i.kind, i.stage), m.n
    from msgs m join items i on i.id = m.item_id
   where m.item_id is not null
  union all
  select project_id, 'item'::text, ''::text, tab, n
    from new_items
$$;

create or replace view public.item_message_counts
with (security_invoker = true) as
  select m.item_id, count(*) as message_count
    from public.messages m
   where m.item_id is not null
     and not m.album_continuation
     and not (
       m.destroy_after_read
       and (
         m.deleted_at is not null
         or exists (
           select 1
             from public.message_user_state s
            where s.message_id = m.id
              and s.user_id = auth.uid()
              and s.hidden_at is not null
         )
       )
     )
   group by m.item_id;
