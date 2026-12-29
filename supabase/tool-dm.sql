-- LePtiGrp - outil partagé « avec des amis » : sa carte arrive dans le chat à deux avec CHAQUE invité (29/12)
-- À lancer après share.sql, tool-created.sql, tool-quiet.sql, event-notes.sql et security.sql. Relançable.
--
-- Pense-bête, compte, sondage, événement, Père Noël secret : à la création avec des amis, ou quand on ajoute
-- quelqu'un plus tard, un message est écrit dans la conv à deux entre celui qui invite et chaque nouvel invité
-- (conv créée si besoin). C'est ce message qui déclenche la notif : une par personne, selon ses réglages.
-- Remplace les notifs « invite » (calendar.sql) et « shared » (share.sql), pour ne pas en envoyer deux.
drop trigger if exists on_event_invite on public.events;
drop function if exists public.notify_event_invite();

create or replace function public.tool_dm_cards()
returns trigger language plpgsql security definer set search_path = public as $$
declare
me uuid := auth.uid();
r jsonb := to_jsonb(new);
kind_ text := tg_argv[0];
name_ text := coalesce(r->>'name', r->>'title', r->>'question');
before_ uuid[] := '{}';
line text;
until_ timestamptz;
u uuid;
conv uuid;
begin
if me is null or new.conversation_id is not null then return null; end if;
if tg_op = 'UPDATE' then before_ := old.participants; end if;
if kind_ = 'event' then
line := '📅 ' || fmt_days((r->>'day')::date, (r->>'at_time')::time, (r->>'end_day')::date)
|| coalesce(' · ' || nullif(r->>'place', ''), '') || fmt_repeat(r->>'repeat', (r->>'repeat_until')::date);
until_ := event_pin_until((r->>'day')::date, (r->>'end_day')::date);
if until_ <= now() then until_ := null; end if;
else
line := case kind_ when 'list' then '📝 Nouveau pense-bête' when 'ledger' then '💶 Nouveau compte'
when 'santa' then '🎅 Nouveau Père Noël secret' else '📊 Sondage : ' || name_ end;
end if;
-- toujours dans le même ordre : deux invitations croisées au même instant ne se bloquent pas
for u in select distinct p from unnest(new.participants) p where p <> me and not p = any(before_) order by p loop
if not is_friend(u) then continue; end if;
conv := get_or_create_dm(u);
-- conv créée à l'instant : lue « maintenant » par défaut, la carte n'y compterait pas comme non lue
update members set last_read_at = now() - interval '1 second' where conversation_id = conv and user_id = u and last_read_at = now();
if kind_ = 'poll' then
insert into messages (conversation_id, author_id, content, poll_id) values (conv, me, line, new.id);
else
perform set_config('leptigrp.activity', 'on', true);
insert into messages (conversation_id, author_id, content, kind, tool, tool_id, tool_name, mentions, mention_all, tool_new, pinned_at, pinned_until, pinned_by)
values (conv, me, line, 'activity', kind_, new.id, name_, '{}', false, true,
case when until_ is not null then now() end, until_, case when until_ is not null then me end);
perform set_config('leptigrp.activity', '', true);
end if;
end loop;
return null;
end $$;
revoke all on function public.tool_dm_cards() from public, anon, authenticated;

-- Suppression : « 🗑 … supprimé » dans mes convs à deux qui ont la carte ; celles des autres changent sur place.
-- Avant la suppression : la carte d'un sondage part avec lui.
create or replace function public.tool_dm_deleted()
returns trigger language plpgsql security definer set search_path = public as $$
declare
me uuid := auth.uid();
kind_ text := tg_argv[0];
name_ text := coalesce(to_jsonb(old)->>'name', to_jsonb(old)->>'title', to_jsonb(old)->>'question');
line text := case kind_ when 'list' then '🗑 Pense-bête supprimé' when 'ledger' then '🗑 Compte supprimé'
when 'poll' then '🗑 Sondage supprimé' when 'event' then '🗑 Événement supprimé' else '🗑 Père Noël secret supprimé' end;
c uuid;
begin
if old.conversation_id is not null or cardinality(old.participants) < 2 then return old; end if;
if me is null or coalesce(current_setting('leptigrp.account', true), '') = 'on' then return old; end if;
for c in select distinct m.conversation_id from messages m join members x on x.conversation_id = m.conversation_id and x.user_id = me
where m.deleted_at is null and case when kind_ = 'poll' then m.poll_id = old.id else m.tool_id = old.id and m.tool_new end loop
perform set_config('leptigrp.activity', 'on', true);
insert into messages (conversation_id, author_id, content, kind, tool, tool_id, tool_name, mentions, mention_all, tool_new)
values (c, me, line, 'activity', kind_, old.id, name_, '{}', false, true);
perform set_config('leptigrp.activity', '', true);
end loop;
if kind_ <> 'poll' then
update messages m set content = line, pinned_at = null, pinned_until = null, pinned_by = null
where m.tool_id = old.id and m.tool_new and m.deleted_at is null
and not exists (select 1 from members x where x.conversation_id = m.conversation_id and x.user_id = me);
end if;
return old;
end $$;
revoke all on function public.tool_dm_deleted() from public, anon, authenticated;

create index if not exists messages_tool_idx on public.messages (tool_id) where tool_id is not null;
create index if not exists messages_poll_idx on public.messages (poll_id) where poll_id is not null;

do $$
declare t text[];
begin
foreach t slice 1 in array array[['lists', 'list'], ['ledgers', 'ledger'], ['polls', 'poll'], ['events', 'event'], ['santas', 'santa']] loop
execute format('drop trigger if exists zz_on_tool_dm on public.%I', t[1]);
execute format('create trigger zz_on_tool_dm after insert or update of participants on public.%I for each row execute function public.tool_dm_cards(%L)', t[1], t[2]);
execute format('drop trigger if exists on_tool_dm_deleted on public.%I', t[1]);
execute format('create trigger on_tool_dm_deleted before delete on public.%I for each row execute function public.tool_dm_deleted(%L)', t[1], t[2]);
end loop;
end $$;

-- Date de l'événement changée : la fin de l'épinglage suit (comme event_autopin pour une conv)
create or replace function public.event_dm_pin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
if new.conversation_id is null and (new.day, new.end_day) is distinct from (old.day, old.end_day) then
update messages set pinned_until = event_pin_until(new.day, new.end_day)
where tool_id = new.id and tool_new and pinned_at is not null and pinned_until is not null;
end if;
return null;
end $$;
revoke all on function public.event_dm_pin() from public, anon, authenticated;
drop trigger if exists on_event_dm_pin on public.events;
create trigger on_event_dm_pin after update of day, end_day on public.events
for each row execute function public.event_dm_pin();

-- Noms des autres invités : déjà visibles pour les pense-bêtes, comptes et sondages partagés ; pareil pour
-- les événements et Pères Noël (sinon « qui vient » oubliait les invités qui ne sont pas mes amis)
create or replace function public.shares_tool(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
select exists (select 1 from lists where conversation_id is null and auth.uid() = any(participants) and other = any(participants))
or exists (select 1 from ledgers where conversation_id is null and auth.uid() = any(participants) and other = any(participants))
or exists (select 1 from polls where conversation_id is null and auth.uid() = any(participants) and other = any(participants))
or exists (select 1 from events where conversation_id is null and auth.uid() = any(participants) and other = any(participants))
or exists (select 1 from santas where conversation_id is null and auth.uid() = any(participants) and other = any(participants))
$$;
