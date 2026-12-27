-- LePtiGrp - Photos des pense-bêtes : sur un élément (item_id) ou sur tout le pense-bête (item_id nul)
-- À lancer après tools.sql, tool_rights.sql et media.sql, AVANT housekeeping.sql : son orphan_files() doit
-- connaître cette table, sinon le ménage de la nuit prendrait ces photos pour des fichiers orphelins.
-- Relançable sans risque.
--
-- Fichier chiffré sur le téléphone, rangé dans le bucket privé « media » : <list_id>/<id de la photo>.
-- Sa clé est dans la ligne list_photos, lisible par les participants du pense-bête (RLS).
-- L'appli envoie d'abord le fichier, puis la ligne (jamais de photo visible sans son fichier).

create table if not exists public.list_photos (
  id         uuid primary key default gen_random_uuid(),
  list_id    uuid not null references public.lists on delete cascade,
  item_id    bigint references public.list_items on delete cascade,
  owner_id   uuid default auth.uid() references public.profiles on delete set null,
  k          text not null check (char_length(k) <= 200),   -- clé du fichier
  w          int  not null check (w between 1 and 10000),
  h          int  not null check (h between 1 and 10000),
  t          text check (t = 'webp'),                       -- absent = JPEG
  th         text not null check (char_length(th) <= 6000 and th like 'data:image/%'),  -- miniature floue
  created_at timestamptz not null default now()
);
create index if not exists list_photos_list_idx on public.list_photos (list_id);
create index if not exists list_photos_item_idx on public.list_photos (item_id);

alter table public.list_photos enable row level security;
drop policy if exists "list photos read" on public.list_photos;
create policy "list photos read" on public.list_photos for select to authenticated using (public.can_access_list(list_id));
drop policy if exists "list photos add" on public.list_photos;
create policy "list photos add" on public.list_photos for insert to authenticated
  with check (owner_id = auth.uid() and public.can_access_list(list_id));
drop policy if exists "list photos delete" on public.list_photos;
create policy "list photos delete" on public.list_photos for delete to authenticated using (public.can_access_list(list_id));
revoke all on public.list_photos from anon, authenticated;
grant select, insert, delete on public.list_photos to authenticated;
grant all on public.list_photos to service_role;

-- Mêmes droits que le reste du contenu (réglage « pense-bêtes » du groupe) ; 40 photos au plus par pense-bête
create or replace function public.list_photos_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare r list_photos := coalesce(new, old);
begin
  if pg_trigger_depth() > 1 or auth.uid() is null then return r; end if;
  if not tool_right((select conversation_id from lists where id = r.list_id), 'list') then
    raise exception 'Seuls les admins de ce groupe peuvent modifier ça';
  end if;
  if tg_op = 'INSERT' then
    if new.item_id is not null and not exists (select 1 from list_items where id = new.item_id and list_id = new.list_id) then
      raise exception 'Cet élément n''est pas dans ce pense-bête';
    end if;
    perform pg_advisory_xact_lock(hashtext('list_photos' || new.list_id::text));
    if (select count(*) from list_photos where list_id = new.list_id) >= 40 then
      raise exception 'Maximum 40 photos par pense-bête';
    end if;
  end if;
  return r;
end $$;
revoke all on function public.list_photos_guard() from public, anon, authenticated;
drop trigger if exists list_photos_guard on public.list_photos;
create trigger list_photos_guard before insert or delete on public.list_photos
  for each row execute function public.list_photos_guard();

-- Fichiers : le 1er dossier est un pense-bête auquel j'ai accès (les règles des conversations restent à côté)
drop policy if exists "list photos file read" on storage.objects;
create policy "list photos file read" on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.can_access_list(public.media_conv(name)));
drop policy if exists "list photos file add" on storage.objects;
create policy "list photos file add" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.can_access_list(public.media_conv(name)));

-- Photo supprimée (à la main, avec son élément ou avec le pense-bête) : fichier effacé par la fonction push
create or replace function public.purge_list_photos()
returns trigger language plpgsql security definer set search_path = public as $$
declare secret text; paths jsonb;
begin
  select jsonb_agg(list_id || '/' || id) into paths from gone;
  if paths is null then return null; end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is null then return null; end if;
  perform net.http_post(
    url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
    body := jsonb_build_object('event', 'purge_paths', 'bucket', 'media', 'paths', paths));
  return null;
end $$;
revoke all on function public.purge_list_photos() from public, anon, authenticated;
drop trigger if exists on_list_photos_deleted on public.list_photos;
create trigger on_list_photos_deleted after delete on public.list_photos
  referencing old table as gone for each statement execute function public.purge_list_photos();

do $$ begin
  alter publication supabase_realtime add table public.list_photos;
exception when duplicate_object then null; end $$;
