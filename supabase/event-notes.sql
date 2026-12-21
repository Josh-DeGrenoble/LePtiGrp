-- LePtiGrp - événements : champ « Notes » + message de création épinglé jusqu'au lendemain de l'événement
-- À lancer après calendar.sql, push-log.sql et tool-created.sql (relançable sans risque), puis security.sql.
--
-- Chacun ses heures (events.flex) : chaque « je viens » a une heure d'arrivée, de départ, ou les deux
-- (event_replies.from_time / to_time ; null = pas de limite de ce côté). Redéfinit activity_event_reply (activity-merge.sql).
-- Notes : texte libre (infos utiles, 2000 caractères max), modifiable par tous ceux qui voient l'événement.
-- Épinglage : le message « 📅 … » de création (tool_new) est épinglé automatiquement jusqu'à la fin du
-- lendemain du (dernier) jour de l'événement, heure de Paris. Récurrent : seulement la 1re fois.
-- Changer la date de l'événement décale la fin de l'épinglage (si le message est encore épinglé).
-- Pas de notif « a épinglé » pour cet épinglage automatique (la création notifie déjà).

alter table public.events add column if not exists notes text;
alter table public.events drop constraint if exists events_notes_check;
alter table public.events add constraint events_notes_check check (char_length(notes) <= 2000);
grant update (notes) on public.events to authenticated;

-- « Chacun ses heures » : pas d'heure fixe, chacun indique de quelle heure à quelle heure il est là
alter table public.events add column if not exists flex boolean not null default false;
grant update (flex) on public.events to authenticated;
-- Heures de la réponse « je viens » (événement flex) : au moins une des deux heures
alter table public.event_replies add column if not exists from_time time;
alter table public.event_replies add column if not exists to_time time;
alter table public.event_replies drop constraint if exists event_replies_times_check;
alter table public.event_replies add constraint event_replies_times_check
  check (from_time is null or to_time is null or to_time > from_time);

-- « 19h », « 19h30 » ; « 19h–23h », « dès 19h » ou « jusqu'à 23h »
create or replace function public.fmt_hm(t time)
returns text language sql immutable as $$ select replace(to_char(t, 'FMHH24"h"MI'), 'h00', 'h') $$;
create or replace function public.fmt_span(f time, t time)
returns text language sql immutable as $$
  select case when f is null and t is null then '' when f is null then ' jusqu''à ' || fmt_hm(t) when t is null then ' dès ' || fmt_hm(f) else ' ' || fmt_hm(f) || '–' || fmt_hm(t) end
$$;

-- Activité « ✓ vient » (activity-merge.sql) + les heures ; un changement d'heures remplace la ligne
create or replace function public.activity_event_reply()
returns trigger language plpgsql security definer set search_path = public as $$
declare e events;
begin
  select * into e from events where id = coalesce(new.event_id, old.event_id);
  if e.conversation_id is null then return null; end if;
  if tg_op = 'UPDATE' and (new.going, new.from_time, new.to_time) is not distinct from (old.going, old.from_time, old.to_time) then return null; end if;
  perform log_activity_kv(e.conversation_id, 'event', e.id, e.title,
    case when tg_op = 'DELETE' then 'n''a plus répondu' when new.going then '✓ vient' || fmt_span(new.from_time, new.to_time) else '✗ ne vient pas' end,
    'reply:' || e.id,
    case when tg_op = 'INSERT' then 'aucune' else old.going::text || fmt_span(old.from_time, old.to_time) end,
    case when tg_op = 'DELETE' then 'aucune' else new.going::text || fmt_span(new.from_time, new.to_time) end);
  return null;
end $$;
revoke all on function public.activity_event_reply() from public, anon, authenticated;

-- Fin de l'épinglage : lendemain du dernier jour, minuit passé (Paris)
create or replace function public.event_pin_until(d date, e date)
returns timestamptz language sql immutable as $$
  select ((coalesce(e, d) + 2)::timestamp at time zone 'Europe/Paris')
$$;

create or replace function public.event_autopin()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  until_ timestamptz := event_pin_until(new.day, new.end_day);
  msg bigint;  -- messages.id est un bigint
begin
  if new.conversation_id is null then return null; end if;
  -- le message de création (écrit / marqué par on_event_activity puis zz_on_tool_created)
  select id into msg from messages
   where conversation_id = new.conversation_id and kind = 'activity' and tool_id = new.id and tool_new
   order by created_at limit 1;
  if msg is null then return null; end if;
  perform set_config('leptigrp.autopin', 'on', true);  -- notify_push : pas de notif d'épinglage
  if tg_op = 'INSERT' or new.conversation_id is distinct from old.conversation_id then
    if until_ > now() then
      update messages set pinned_at = now(), pinned_until = until_, pinned_by = new.owner_id
       where id = msg and pinned_at is null;
    end if;
  elsif (new.day, new.end_day) is distinct from (old.day, old.end_day) then
    -- date changée : la fin suit, seulement si le message est encore épinglé jusqu'à une date
    update messages set pinned_until = until_
     where id = msg and pinned_at is not null and pinned_until is not null;
  end if;
  perform set_config('leptigrp.autopin', '', true);
  return null;
end $$;
revoke all on function public.event_autopin() from public, anon, authenticated;

-- « zzz_ » : passe après zz_on_tool_created (qui marque le message de création)
drop trigger if exists zzz_on_event_autopin on public.events;
create trigger zzz_on_event_autopin after insert or update of conversation_id, day, end_day on public.events
  for each row execute function public.event_autopin();

-- Même fonction que push-log.sql, + rien pour l'épinglage automatique ci-dessus
create or replace function public.notify_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare secret text;
begin
  -- épinglage : seulement quand un message non épinglé vient de l'être (pas quand on change la durée)
  if tg_op = 'UPDATE' and (new.pinned_at is null or old.pinned_at is not null
                           or current_setting('leptigrp.autopin', true) = 'on') then
    return new;
  end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is null then return new; end if;
  perform net.http_post(
    url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
    body := jsonb_build_object('event', case when tg_op = 'INSERT' then 'message' else 'pin' end, 'message_id', new.id),
    timeout_milliseconds := 15000
  );
  return new;
end $$;
