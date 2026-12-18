-- =====================================================================
-- LePtiGrp - journal des notifications (pour comprendre une notif pas reçue)
-- À lancer après push.sql (relançable, peut être lancé après security.sql).
--
-- La fonction push écrit une ligne par destinataire et par appareil : envoyée, refusée par le service
-- push (code), pas envoyée à cause des réglages, ou aucun appareil enregistré. Gardé 7 jours.
-- Lisible seulement par les admins de l'appli (Admin > Notifications > Historique).
-- Redéfinit aussi notify_push() avec un délai d'attente plus long (démarrage à froid de la fonction).
-- =====================================================================

create table if not exists public.push_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  event      text not null,
  message_id bigint,
  conv       uuid,
  user_id    uuid,
  device     text,          -- fin de l'adresse de l'appareil (pour distinguer téléphone / ordinateur)
  status     int,           -- 201 envoyée, 410 expirée… ; null = pas envoyée (voir note)
  note       text
);
create index if not exists push_log_user_idx on public.push_log (user_id, at desc);
alter table public.push_log enable row level security;
drop policy if exists "push log read" on public.push_log;
drop policy if exists "push log admin read" on public.push_log;
create policy "push log admin read" on public.push_log for select to authenticated
  using (public.is_app_admin());
revoke all on public.push_log from anon, authenticated;
grant select on public.push_log to authenticated;
grant all on public.push_log to service_role;

-- Appel de la fonction push : 15 s au lieu de 5 (démarrage à froid + envoi à plusieurs appareils)
create or replace function public.notify_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare secret text;
begin
  -- épinglage : seulement quand un message non épinglé vient de l'être (pas quand on change la durée)
  if tg_op = 'UPDATE' and (new.pinned_at is null or old.pinned_at is not null
                           or current_setting('leptigrp.autopin', true) = 'on') then  -- épinglage auto (event-notes.sql)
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
