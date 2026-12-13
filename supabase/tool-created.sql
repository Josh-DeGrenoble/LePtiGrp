-- LePtiGrp - la création d'un outil lié à une conv s'affiche TOUJOURS dans le chat
-- À lancer après activity.sql, calendar.sql, santa.sql et share.sql (relançable sans risque).
--
-- Pense-bête, compte, événement, Père Noël secret : créé dans une conv (ou rattaché plus tard
-- avec « Partager » → conv), un message d'activité marqué tool_new est écrit. Ce message
-- s'affiche quels que soient les réglages « Chat » de la conv (les modifs suivantes, elles,
-- restent soumises au réglage). Les sondages ont déjà leur carte votable dans le chat.

alter table public.messages add column if not exists tool_new boolean not null default false;

-- tool est contrôlé ailleurs (event, santa…) : on ne touche pas à la contrainte ici.
create or replace function public.activity_tool_created()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  kind_ text := case tg_table_name when 'lists' then 'list' when 'ledgers' then 'ledger'
                                   when 'events' then 'event' when 'santas' then 'santa' end;
  name_ text := coalesce(to_jsonb(new)->>'name', to_jsonb(new)->>'title');  -- name (listes, comptes) ou title
  conv uuid := new.conversation_id;
  me uuid := auth.uid();
begin
  if conv is null or me is null then return null; end if;
  if tg_op = 'UPDATE' and old.conversation_id is not null then return null; end if;
  if not exists (select 1 from members where conversation_id = conv and user_id = me) then return null; end if;
  -- Événement / Père Noël : leur trigger a déjà écrit la ligne de création (📅…, 🎅…) → on la marque
  update messages set tool_new = true
   where id = (select id from messages where conversation_id = conv and kind = 'activity'
                 and tool_id = new.id and author_id = me order by created_at desc limit 1);
  if found then return null; end if;  -- (messages.id est un bigint : pas de returning dans une variable uuid)
  perform set_config('leptigrp.activity', 'on', true);
  insert into messages (conversation_id, author_id, content, kind, tool, tool_id, tool_name, mentions, mention_all, tool_new)
  values (conv, me, case kind_
      when 'list' then '📝 Nouveau pense-bête'
      when 'ledger' then '💶 Nouveau compte'
      when 'event' then '📅 Nouvel événement'
      else '🎅 Nouveau Père Noël secret' end,
    'activity', kind_, new.id, name_, '{}', false, true);
  perform set_config('leptigrp.activity', '', true);
  update conversations set last_message_at = now() where id = conv;
  return null;
end $$;
revoke all on function public.activity_tool_created() from public, anon, authenticated;

-- « zz_ » : passe après on_event_activity / on_santa_activity (ordre alphabétique des triggers)
drop trigger if exists zz_on_tool_created on public.lists;
create trigger zz_on_tool_created after insert or update of conversation_id on public.lists
  for each row execute function public.activity_tool_created();
drop trigger if exists zz_on_tool_created on public.ledgers;
create trigger zz_on_tool_created after insert or update of conversation_id on public.ledgers
  for each row execute function public.activity_tool_created();
drop trigger if exists zz_on_tool_created on public.events;
create trigger zz_on_tool_created after insert or update of conversation_id on public.events
  for each row execute function public.activity_tool_created();
drop trigger if exists zz_on_tool_created on public.santas;
create trigger zz_on_tool_created after insert or update of conversation_id on public.santas
  for each row execute function public.activity_tool_created();
