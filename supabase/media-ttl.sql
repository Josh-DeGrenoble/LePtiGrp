-- =====================================================================
-- LePtiGrp - durée de vie des photos et vidéos d'une conversation (le stockage gratuit fait 1 Go en tout)
-- Réglage par conv : garder pour toujours (défaut) ou effacer après 7, 30, 90 ou 365 jours.
-- Les fichiers sont effacés par la fonction push (seule à pouvoir supprimer du stockage) ; le message reste,
-- avec « Photo expirée ». Les fichiers joints (PDF…) ne sont jamais effacés.
-- Bucket media : 25 Mo max par fichier (vidéos compressées à 20 Mo par l'appli).
-- À lancer après snap.sql et deleted.sql. Relançable sans risque.
-- =====================================================================
alter table public.conversations add column if not exists media_ttl int check (media_ttl in (7, 30, 90, 365));
alter table public.messages add column if not exists media_expired_at timestamptz;
create index if not exists messages_media_ttl on public.messages (conversation_id, created_at)
  where has_media and media_expired_at is null and deleted_at is null;

update storage.buckets set file_size_limit = 25 * 1024 * 1024 where id = 'media';

-- Règle la durée : groupe = droit « modifier nom et photo » ; conv à deux = l'un ou l'autre
create or replace function public.set_media_ttl(conv uuid, days int)
returns void language plpgsql security definer set search_path = public as $$
declare g boolean;
begin
  select is_group into g from conversations where id = conv;
  if g is null or not public.is_member(conv) then raise exception 'Conversation introuvable'; end if;
  if g and not public.can(conv, 'edit_info') then raise exception 'Réservé aux admins du groupe'; end if;
  if days is not null and days not in (7, 30, 90, 365) then raise exception 'Durée invalide'; end if;
  update conversations set media_ttl = days where id = conv;
end $$;
revoke all on function public.set_media_ttl(uuid, int) from public, anon;
grant execute on function public.set_media_ttl(uuid, int) to authenticated;

-- Chaque nuit : efface les fichiers trop vieux (500 au plus par passage)
create or replace function public.expire_media()
returns int language plpgsql security definer set search_path = public as $$
declare secret text; m record; n int := 0;
begin
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is null then return 0; end if;
  for m in
    select x.id, x.conversation_id, x.client_id from messages x join conversations c on c.id = x.conversation_id
     where c.media_ttl is not null and x.has_media and x.media_expired_at is null and x.deleted_at is null
       and coalesce(x.media_kind, 'photo') <> 'file' and x.client_id is not null
       and x.created_at < now() - make_interval(days => c.media_ttl)
     order by x.created_at limit 500
  loop
    perform net.http_post(
      url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
      body := jsonb_build_object('event', 'purge_file', 'conv', m.conversation_id, 'file', m.client_id));
    update messages set media_expired_at = now(), has_media = false where id = m.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.expire_media() from public, anon, authenticated;

do $$ begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'expire-media';
    perform cron.schedule('expire-media', '7 4 * * *', 'select public.expire_media()');
  end if;
end $$;
