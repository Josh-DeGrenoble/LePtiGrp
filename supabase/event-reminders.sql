-- LePtiGrp - Rappels d'événement : chacun règle le sien (à l'heure de l'événement et / ou un délai avant)
-- À lancer après event-notes.sql (relançable sans risque).
--
-- remind = minutes avant le début (0 = à l'heure de l'événement). Événement sans heure (ou « heures libres ») : 9 h.
-- Chaque minute, les rappels échus deviennent des lignes de `reminders`, envoyées par la fonction push comme les autres rappels.

create table if not exists public.event_reminders (
  event_id uuid not null references public.events on delete cascade,
  user_id  uuid not null default auth.uid() references public.profiles on delete cascade,
  remind   int[] not null,
  set_at   timestamptz not null default now(),
  primary key (event_id, user_id)
);
alter table public.event_reminders drop constraint if exists event_reminders_remind_check;
alter table public.event_reminders add constraint event_reminders_remind_check
  check (cardinality(remind) between 1 and 4 and array_position(remind, null) is null and 0 <= all (remind) and 525600 >= all (remind));
alter table public.event_reminders enable row level security;
drop policy if exists "event reminders own" on public.event_reminders;
create policy "event reminders own" on public.event_reminders for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.can_access_event(event_id));
revoke all on public.event_reminders from public, anon, authenticated;
grant select, insert, update, delete on public.event_reminders to authenticated;

-- set_at suit chaque changement : un rappel dont l'heure est déjà passée au moment du réglage n'est pas envoyé
create or replace function public.event_reminder_touch()
returns trigger language plpgsql set search_path = public as $$ begin new.set_at := now(); return new; end $$;
revoke all on function public.event_reminder_touch() from public, anon, authenticated;
drop trigger if exists on_event_reminder_touch on public.event_reminders;
create trigger on_event_reminder_touch before insert or update on public.event_reminders
  for each row execute function public.event_reminder_touch();

-- La notification ouvre l'événement
alter table public.reminders add column if not exists event_id uuid references public.events on delete cascade;

-- Une occurrence commence-t-elle ce jour-là ? (mêmes règles que startsOn dans src/lib/tools.ts)
create or replace function public.event_starts_on(p_day date, p_repeat text, p_until date, d date)
returns boolean language sql immutable as $$
  select d >= p_day and (p_until is null or d <= p_until) and case p_repeat
    when 'day' then true
    when 'week' then (d - p_day) % 7 = 0
    when 'month' then extract(day from d) = extract(day from p_day)
    -- 29 février : le 28 les années non bissextiles
    when 'year' then extract(month from d) = extract(month from p_day) and extract(day from d) =
      least(extract(day from p_day), extract(day from date_trunc('month', d) + interval '1 month - 1 day'))
    else d = p_day end
$$;
revoke all on function public.event_starts_on(date, text, date, date) from public, anon, authenticated;

create or replace function public.queue_event_reminders(p_now timestamptz default now())
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into reminders (user_id, event_id, message, remind_at, client_id)
  select x.user_id, x.event_id,
    left(x.title || ' : ' || case
      when x.m = 0 and x.timed then 'c''est maintenant'
      else case x.d - (p_now at time zone 'Europe/Paris')::date when 0 then 'aujourd''hui' when 1 then 'demain' else 'le ' || to_char(x.d, 'DD/MM') end
        || case when x.timed then ' à ' || fmt_hm(x.t) else '' end end
      || case when x.place is null then '' else ' · ' || x.place end, 200),
    x.due, md5(x.event_id::text || x.user_id::text || extract(epoch from x.due)::bigint::text || ':' || x.m)::uuid
  from (
    select r.user_id, r.set_at, r.event_id, e.title, e.place, m, c.d, s.t, s.timed,
      -- jours entiers retirés sur la date : « 1 jour avant » garde la même heure au changement d'heure
      ((c.d - m / 1440) + s.t) at time zone 'Europe/Paris' - make_interval(mins => m % 1440) as due
    from event_reminders r
    join events e on e.id = r.event_id
    cross join lateral unnest(r.remind) m
    cross join lateral (select case when e.at_time is null or e.flex then time '09:00' else e.at_time end as t, e.at_time is not null and not e.flex as timed) s
    cross join lateral (select ((p_now + make_interval(mins => m)) at time zone 'Europe/Paris')::date + k as d from generate_series(-1, 1) k) c
    where event_starts_on(e.day, e.repeat, e.repeat_until, c.d)
      -- toujours dans l'événement, et je n'ai pas répondu « je ne viens pas »
      and case when e.conversation_id is null then r.user_id = any (e.participants)
               else exists (select 1 from members where conversation_id = e.conversation_id and user_id = r.user_id) end
      and not exists (select 1 from event_replies v where v.event_id = e.id and v.user_id = r.user_id and not v.going)
  ) x
  where x.due <= p_now and x.due > p_now - interval '10 minutes' and x.due >= date_trunc('minute', x.set_at)
  on conflict (client_id) do nothing;
  get diagnostics n = row_count;
  if n > 0 then perform send_due_reminders(); end if;
  return n;
end $$;
revoke all on function public.queue_event_reminders(timestamptz) from public, anon, authenticated;

select cron.unschedule('event-reminders') where exists (select 1 from cron.job where jobname = 'event-reminders');
select cron.schedule('event-reminders', '* * * * *', 'select public.queue_event_reminders()');
