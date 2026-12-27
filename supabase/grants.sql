-- Droits d'accès de l'appli aux tables (la sécurité ligne par ligne reste assurée par les règles RLS).
-- Nécessaire sur les projets Supabase qui n'exposent pas automatiquement les nouvelles tables.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- La fonction « push » (clé service_role) doit pouvoir tout lire/écrire : sans ça, « permission denied »
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- Colonnes modifiables uniquement
revoke update on public.profiles, public.members from authenticated;
grant update (display_name, avatar_url) on public.profiles to authenticated;
grant update (is_favorite, notify_all, notify_mentions, notify_pins, hidden_at, last_read_at) on public.members to authenticated;

-- Fonctions internes (cron) et colonnes figées des outils : à refermer après le « grant » ci-dessus (voir security.sql)
do $$
declare f text;
begin
  foreach f in array array['public.send_due_reminders()', 'public.check_usage()', 'public.usage_now()',
                         'public.log_activity(uuid, text, uuid, text, text)', 'public.log_activity_kv(uuid, text, uuid, text, text, text, text, text)',
                         'public.purge_media(uuid)', 'public.circle_enroll(uuid, uuid)', 'public.unread_counts(uuid[])',
                         'public.notif_read(uuid, uuid, timestamptz)', 'public.notif_reply(uuid, uuid, int, uuid, text, timestamptz)'] loop
    if to_regprocedure(f) is not null then execute format('revoke execute on function %s from public, anon, authenticated', f); end if;
  end loop;
  if to_regclass('public.lists') is not null then
    revoke update on public.lists, public.ledgers, public.polls from authenticated;
    grant update (name, categories) on public.lists to authenticated;
    grant update (name) on public.ledgers to authenticated;
    grant update (question) on public.polls to authenticated;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'lists' and column_name = 'ledger_id') then
    grant update (ledger_id) on public.lists to authenticated;  -- liste liée à un compte (activity.sql)
  end if;
  if to_regclass('public.events') is not null then  -- calendrier (calendar.sql)
    revoke update on public.events from authenticated;
    grant update (title, day, at_time, place, repeat, repeat_until) on public.events to authenticated;
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name = 'end_day') then
      grant update (end_day) on public.events to authenticated;  -- plusieurs jours (calendar.sql)
    end if;
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name = 'notes') then
      grant update (notes) on public.events to authenticated;  -- notes (event-notes.sql)
    end if;
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name = 'flex') then
      grant update (flex) on public.events to authenticated;  -- chacun ses heures (event-notes.sql)
    end if;
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name = 'is_birthday') then
      grant update (is_birthday) on public.events to authenticated;  -- anniversaire (event-birthday.sql)
    end if;
  end if;
  if to_regclass('public.event_files') is not null then  -- pièces jointes (event_files.sql) : seulement la case « visible »
    revoke update on public.event_files from authenticated;
    grant update (shared, k, kpk) on public.event_files to authenticated;
  end if;
  if to_regclass('public.santas') is not null then  -- Père Noël secret (santa.sql) : drawn_at seulement via draw_santa
    revoke update on public.santas, public.santa_players from authenticated;
    revoke insert, update, delete on public.santa_pairs from authenticated;
    grant update (title, budget, exchange_day) on public.santas to authenticated;
    grant update (wish) on public.santa_players to authenticated;
  end if;
  -- réglages de l'activité des outils (activity.sql)
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'members' and column_name = 'show_tools') then
    grant update (show_tools, notify_tools) on public.members to authenticated;
    grant update (show_tools_default, notify_tools_default) on public.profiles to authenticated;
  end if;
end $$;
