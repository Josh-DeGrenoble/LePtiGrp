-- =====================================================================
-- LePtiGrp - ménage automatique de la nuit (4 h 50) : tout ce qui prend de la place pour rien.
-- À lancer après orphans.sql, snap.sql, list_photos.sql, event_files.sql et media-ttl.sql. Relançable sans risque.
-- Fonction push à redéployer (event 'purge_paths').
--
--   1. Fichiers orphelins du stockage (plus de 7 jours, pour laisser le temps à un envoi hors ligne) :
--        media/<conv>/<client_id>   sans message vivant qui a encore son fichier (has_media)
--        media/<pense-bête>/<id>    sans ligne list_photos
--        event-files/<event>/<id>   sans ligne event_files
--        avatars/<user>/<date>.jpg  photo de profil ou de groupe remplacée (plus utilisée nulle part)
--      Effacés par la fonction push (seule à pouvoir supprimer du stockage), 100 par appel.
--   2. Lignes inutiles : vus (media_views) des messages supprimés, historique de pg_cron (> 7 jours :
--      2 tâches tournent chaque minute, soit ~3 000 lignes par jour sinon), journal du ménage (> 90 jours).
--   3. Comptes créés par erreur ou abandonnés (orphan_candidates, orphans.sql) : supprimés comme
--      « Supprimer mon compte » (anonymisation). 20 au plus par nuit. Jo, Tibo et les admins jamais.
-- Résultat de chaque passage dans housekeeping_log (visible dans /admin > Ménage).
-- =====================================================================

create table if not exists public.housekeeping_log (
  id     bigint generated always as identity primary key,
  at     timestamptz not null default now(),
  counts jsonb not null default '{}',
  accounts text[] not null default '{}'   -- noms des comptes supprimés
);
alter table public.housekeeping_log enable row level security;
drop policy if exists "housekeeping admin read" on public.housekeeping_log;
create policy "housekeeping admin read" on public.housekeeping_log for select to authenticated using (public.is_app_admin());
revoke all on public.housekeeping_log from anon, authenticated;
grant select on public.housekeeping_log to authenticated;
grant all on public.housekeeping_log to service_role;

-- Fichiers du stockage qui ne servent plus (lecture seule)
create or replace function public.orphan_files()
returns table (bucket text, path text, size bigint)
language sql stable security definer set search_path = public, storage as $$
  select o.bucket_id::text, o.name, coalesce((o.metadata->>'size')::bigint, 0)
    from storage.objects o
   where o.created_at < now() - interval '7 days'
     and case o.bucket_id
       when 'media' then not exists (
         select 1 from public.messages m
          where m.conversation_id::text = split_part(o.name, '/', 1)
            and m.client_id::text = split_part(o.name, '/', 2)
            and m.has_media)
         and not exists (
         select 1 from public.list_photos p
          where p.list_id::text = split_part(o.name, '/', 1) and p.id::text = split_part(o.name, '/', 2))
       when 'event-files' then not exists (
         select 1 from public.event_files f
          where f.event_id::text = split_part(o.name, '/', 1) and f.id::text = split_part(o.name, '/', 2))
       when 'avatars' then not exists (
         select 1 from public.profiles p where p.avatar_url like '%/avatars/' || o.name)
         and not exists (select 1 from public.conversations c where c.avatar_url like '%/avatars/' || o.name)
       else false end;
$$;
revoke all on function public.orphan_files() from public, anon, authenticated;

create or replace function public.run_housekeeping()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  secret text; b text; paths text[]; total int := 0; n int; res jsonb := '{}'; names text[] := '{}'; ids uuid[];
begin
  -- 1. Fichiers orphelins
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is not null then
    for b in select unnest(array['media', 'event-files', 'avatars']) loop
      n := 0;
      for paths in
        select array_agg(path) from (
          select path, (row_number() over () - 1) / 100 as grp from public.orphan_files() where bucket = b limit 2000) t
         group by grp
      loop
        perform net.http_post(
          url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
          body := jsonb_build_object('event', 'purge_paths', 'bucket', b, 'paths', to_jsonb(paths)));
        n := n + coalesce(array_length(paths, 1), 0);
      end loop;
      res := res || jsonb_build_object('files_' || replace(b, '-', '_'), n);
    end loop;
  end if;

  -- 2. Lignes inutiles
  delete from media_views v using messages m where m.id = v.message_id and m.deleted_at is not null;
  get diagnostics n = row_count; res := res || jsonb_build_object('media_views', n);
  if to_regclass('cron.job_run_details') is not null then
    execute 'delete from cron.job_run_details where end_time < now() - interval ''7 days''';
    get diagnostics n = row_count; res := res || jsonb_build_object('cron_runs', n);
  end if;
  delete from housekeeping_log where at < now() - interval '90 days';

  -- 3. Comptes abandonnés (20 par nuit au plus)
  select array_agg(c.id), array_agg(c.display_name) into ids, names
    from (select id, display_name from public.orphan_candidates() limit 20) c;
  n := case when ids is null then 0 else public.delete_orphans(ids) end;
  res := res || jsonb_build_object('accounts', n);

  insert into housekeeping_log (counts, accounts) values (res, case when n > 0 then names else '{}' end);
  return res;
end $$;
revoke all on function public.run_housekeeping() from public, anon, authenticated;

-- Bouton « Lancer maintenant » de /admin
create or replace function public.admin_run_housekeeping()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_app_admin() then raise exception 'Réservé à l''admin'; end if;
  return public.run_housekeeping();
end $$;
revoke all on function public.admin_run_housekeeping() from public, anon;
grant execute on function public.admin_run_housekeeping() to authenticated;

-- Place que libérera le prochain ménage (pour /admin)
create or replace function public.admin_housekeeping_preview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_app_admin() then raise exception 'Réservé à l''admin'; end if;
  return jsonb_build_object(
    'files', (select count(*) from public.orphan_files()),
    'bytes', (select coalesce(sum(size), 0) from public.orphan_files()),
    'media_views', (select count(*) from media_views v join messages m on m.id = v.message_id where m.deleted_at is not null));
end $$;
revoke all on function public.admin_housekeeping_preview() from public, anon;
grant execute on function public.admin_housekeeping_preview() to authenticated;

do $$ begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'housekeeping';
    perform cron.schedule('housekeeping', '50 4 * * *', 'select public.run_housekeeping()');
  end if;
end $$;
