-- LePtiGrp - Pièces jointes des événements (billet de concert, PDF, photo…)
-- À lancer après calendar.sql et cleanup.sql (relançable sans risque), puis grants.sql et security.sql.
--
-- Sécurité :
-- - Chaque fichier est CHIFFRÉ sur le téléphone avant l'envoi (XChaCha20/secretbox, clé propre au fichier) :
--   le stockage ne contient que des octets illisibles.
-- - Fichier privé (case « Visible par les autres » décochée) : sa clé est scellée pour le seul compte de
--   son auteur (crypto_box_seal) : ni les autres, ni le serveur ne peuvent l'ouvrir.
--   Fichier visible : la clé est lisible par les participants de l'événement (RLS).
-- - Bucket privé « event-files » : lecture seulement si la ligne event_files le permet ; personne ne peut
--   écraser ou supprimer un fichier (seule la fonction push efface, après suppression de la ligne).
-- - Taille max 10 Mo, types autorisés (liste blanche), nom de fichier nettoyé.

create table if not exists public.event_files (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references public.events on delete cascade,
  owner_id   uuid not null default auth.uid() references public.profiles on delete cascade,
  name       text not null check (char_length(name) between 1 and 120 and name !~ '[/\\[:cntrl:]<>:"|?*]'),
  mime       text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif',
                                           'image/heic', 'image/heif', 'application/vnd.apple.pkpass', 'text/plain')),
  size       int  not null check (size between 1 and 10485760),
  shared     boolean not null default false,
  k          text not null check (char_length(k) <= 200),   -- clé du fichier (en clair si visible, scellée sinon)
  kpk        text check (char_length(kpk) <= 100),          -- clé publique de l'auteur qui a scellé k (fichier privé)
  created_at timestamptz not null default now(),
  constraint event_files_key_check check (shared = (kpk is null))
);
create index if not exists event_files_event_idx on public.event_files (event_id);

-- Au plus 10 fichiers par personne et par événement
create or replace function public.event_files_limit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('event_files' || new.event_id::text || new.owner_id::text));
  if (select count(*) from event_files where event_id = new.event_id and owner_id = new.owner_id) >= 10 then
    raise exception 'Maximum 10 fichiers par événement';
  end if;
  return new;
end $$;
revoke all on function public.event_files_limit() from public, anon, authenticated;
drop trigger if exists event_files_limit on public.event_files;
create trigger event_files_limit before insert on public.event_files for each row execute function public.event_files_limit();

-- ---------- Accès (RLS) -----------------------------------------------
-- Voir : il faut avoir accès à l'événement, et que le fichier soit à soi ou visible.
-- Ajouter : à son nom, sur un événement auquel on a accès (comme répondre « je viens » : libre).
-- Modifier (case visible) / supprimer : l'auteur seulement.
alter table public.event_files enable row level security;
drop policy if exists "event files read" on public.event_files;
create policy "event files read" on public.event_files for select to authenticated
  using ((owner_id = auth.uid() or shared) and public.can_access_event(event_id));
drop policy if exists "event files add" on public.event_files;
create policy "event files add" on public.event_files for insert to authenticated
  with check (owner_id = auth.uid() and public.can_access_event(event_id));
drop policy if exists "event files edit" on public.event_files;
create policy "event files edit" on public.event_files for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid() and public.can_access_event(event_id));
drop policy if exists "event files delete" on public.event_files;
create policy "event files delete" on public.event_files for delete to authenticated using (owner_id = auth.uid());
grant select, insert, delete on public.event_files to authenticated;
revoke update on public.event_files from authenticated;
grant update (shared, k, kpk) on public.event_files to authenticated;
grant all on public.event_files to service_role;

do $$ begin
  begin alter publication supabase_realtime add table public.event_files; exception when others then null; end;
end $$;

-- ---------- Stockage : bucket privé, chemin <event_id>/<file_id> -----------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-files', 'event-files', false, 10486784, array['application/octet-stream'])  -- 10 Mo + en-tête du chiffrement
on conflict (id) do update set public = false, file_size_limit = 10486784, allowed_mime_types = array['application/octet-stream'];

-- (paramètre « obj » et pas « name » : event_files a une colonne name, qui serait prise à sa place)
-- La ligne event_files qui correspond à un fichier du bucket, si l'utilisateur y a droit
create or replace function public.event_file_ok(obj text, upload boolean)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select (f.owner_id = auth.uid() or (f.shared and not upload)) and can_access_event(f.event_id)
    from event_files f
    where (storage.foldername(obj))[1] ~ '^[0-9a-f-]{36}$' and storage.filename(obj) ~ '^[0-9a-f-]{36}$'
      and f.event_id = ((storage.foldername(obj))[1])::uuid and f.id = (storage.filename(obj))::uuid
      and array_length(storage.foldername(obj), 1) = 1
  ), false)
$$;
revoke all on function public.event_file_ok(text, boolean) from public, anon;
grant execute on function public.event_file_ok(text, boolean) to authenticated;

drop policy if exists "event files read" on storage.objects;
drop policy if exists "event files upload" on storage.objects;
create policy "event files read" on storage.objects for select to authenticated
  using (bucket_id = 'event-files' and public.event_file_ok(name, false));
-- envoi : la ligne doit exister d'abord (à son nom) ; pas de policy update/delete : pas d'écrasement possible
create policy "event files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'event-files' and public.event_file_ok(name, true));

-- ---------- Nettoyage : ligne supprimée (à la main, avec l'événement ou la conversation) → fichier effacé ----------
create or replace function public.purge_event_file()
returns trigger language plpgsql security definer set search_path = public as $$
declare secret text;
begin
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is null then return null; end if;
  perform net.http_post(
    url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
    body := jsonb_build_object('event', 'purge_event_file', 'event_id', old.event_id, 'file', old.id));
  return null;
end $$;
revoke all on function public.purge_event_file() from public, anon, authenticated;
drop trigger if exists on_event_file_deleted on public.event_files;
create trigger on_event_file_deleted after delete on public.event_files
  for each row execute function public.purge_event_file();

-- Compte supprimé (profil anonymisé) : ses fichiers privés ne peuvent plus être ouverts par personne → effacés
create or replace function public.purge_private_files()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    delete from event_files where owner_id = new.id and not shared;
  end if;
  return null;
end $$;
revoke all on function public.purge_private_files() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'deleted_at') then
    drop trigger if exists on_profile_deleted_files on public.profiles;
    create trigger on_profile_deleted_files after update of deleted_at on public.profiles
      for each row execute function public.purge_private_files();
  end if;
end $$;
