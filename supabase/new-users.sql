-- =====================================================================
-- LePtiGrp - notification aux admins de l'appli à chaque nouveau compte
-- Contenu : nom du compte, cercle d'amis rejoint (ou aucun), Google ou email.
-- Envoyée au bon moment (le cercle est rejoint APRÈS la 1re connexion, via le lien gardé sur le téléphone) :
--   - dès que le compte rejoint un cercle,
--   - sinon 5 min après sa 1re connexion (« Aucun cercle »),
--   - sinon au bout de 24 h (« pas encore connecté », ex. email jamais confirmé).
-- Une seule notif par compte. Relançable sans risque. Prérequis : push.sql (secret push_secret dans le Vault).
-- Après ce fichier : redéployer la fonction push (nouvel événement 'new_user').
-- =====================================================================
create table if not exists public.new_user_alerts (
  user_id    uuid primary key references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  sent_at    timestamptz
);
create index if not exists new_user_alerts_pending on public.new_user_alerts (created_at) where sent_at is null;
alter table public.new_user_alerts enable row level security;  -- aucune policy : invisible depuis l'appli
revoke all on public.new_user_alerts from anon, authenticated;

-- Construit le texte et l'envoie aux admins (fonction push, event 'new_user'). Marque envoyé d'abord : jamais deux fois.
create or replace function public.send_new_user_alert(who uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  secret text; p profiles; u auth.users; circles text; body text;
begin
  update new_user_alerts set sent_at = now() where user_id = who and sent_at is null;
  if not found then return; end if;
  select * into p from profiles where id = who;
  select * into u from auth.users where id = who;
  if p.id is null or p.deleted_at is not null or u.id is null then return; end if;
  select string_agg(c.name, ', ' order by m.joined_at) into circles
    from circle_members m join friend_circles c on c.id = m.circle_id where m.user_id = who;
  body := coalesce('Cercle : ' || circles, 'Aucun cercle')
    || case when u.raw_app_meta_data->>'provider' = 'google' then ' · Google' else '' end
    || case when u.last_sign_in_at is null then ' · pas encore connecté' else '' end;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is null then return; end if;
  perform net.http_post(
    url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
    body := jsonb_build_object('event', 'new_user', 'user_id', who,
                               'title', '👤 Nouveau compte : ' || p.display_name, 'body', body),
    timeout_milliseconds := 15000
  );
end $$;
revoke all on function public.send_new_user_alert(uuid) from public, anon, authenticated;

-- Nouveau profil (= nouveau compte) : en attente de notif
create or replace function public.queue_new_user_alert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into new_user_alerts (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;
revoke all on function public.queue_new_user_alert() from public, anon, authenticated;
drop trigger if exists on_profile_new_user_alert on public.profiles;
create trigger on_profile_new_user_alert after insert on public.profiles
  for each row execute function public.queue_new_user_alert();

-- Cercle rejoint par un compte encore en attente : notif tout de suite (avec le nom du cercle)
create or replace function public.circle_new_user_alert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from new_user_alerts where user_id = new.user_id and sent_at is null) then
    perform send_new_user_alert(new.user_id);
  end if;
  return new;
end $$;
revoke all on function public.circle_new_user_alert() from public, anon, authenticated;
drop trigger if exists on_circle_new_user_alert on public.circle_members;
create trigger on_circle_new_user_alert after insert on public.circle_members
  for each row execute function public.circle_new_user_alert();

-- Toutes les 2 min : comptes connectés depuis 5 min sans cercle, ou créés il y a 24 h ; ménage des envoyées > 30 j
create or replace function public.send_new_user_alerts()
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select a.user_id from new_user_alerts a join auth.users u on u.id = a.user_id
     where a.sent_at is null
       and (u.last_sign_in_at < now() - interval '5 minutes' or a.created_at < now() - interval '24 hours')
     limit 20
  loop
    perform send_new_user_alert(r.user_id);
  end loop;
  delete from new_user_alerts where sent_at < now() - interval '30 days';
end $$;
revoke all on function public.send_new_user_alerts() from public, anon, authenticated;

do $$ begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'new-user-alerts';
    perform cron.schedule('new-user-alerts', '*/2 * * * *', 'select public.send_new_user_alerts()');
  end if;
end $$;
