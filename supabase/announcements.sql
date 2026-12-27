-- =====================================================================
-- LePtiGrp - annonces envoyées par les admins de l'appli (conv officielle « LePtiGrp », lecture seule).
-- Relançable sans risque. Prérequis : schema.sql, extras.sql (app_admins), account.sql, push.sql.
-- Après ce fichier : redéployer la fonction push (nouvel événement 'announcement').
-- Texte et fichiers en clair (pas de chiffrement de bout en bout) : même contenu pour tous.
-- L'appli n'écrit jamais dans ces tables : tout passe par les fonctions ci-dessous.
-- =====================================================================
create table if not exists public.announcements (
  id         uuid primary key,
  author_id  uuid references public.profiles on delete set null,
  title      text not null check (char_length(trim(title)) between 1 and 80),
  body       text not null default '' check (char_length(body) <= 4000),
  files      jsonb not null default '[]',   -- [{p: chemin dans le bucket, n: nom, m: type, s: taille}]
  target     text check (char_length(target) <= 200),  -- résumé des destinataires, pour l'historique admin
  test       boolean not null default false,           -- envoyée à moi seul pour vérifier
  created_at timestamptz not null default now()
);
create table if not exists public.announcement_recipients (
  announcement_id uuid not null references public.announcements on delete cascade,
  user_id         uuid not null references public.profiles on delete cascade,
  read_at         timestamptz,
  primary key (announcement_id, user_id)
);
create index if not exists announcement_recipients_user on public.announcement_recipients (user_id);

alter table public.announcements enable row level security;
alter table public.announcement_recipients enable row level security;
drop policy if exists "announcement recipients read" on public.announcement_recipients;
create policy "announcement recipients read" on public.announcement_recipients for select to authenticated
  using (user_id = auth.uid() or public.is_app_admin());
drop policy if exists "announcements read" on public.announcements;
create policy "announcements read" on public.announcements for select to authenticated
  using (public.is_app_admin() or exists (
    select 1 from public.announcement_recipients r where r.announcement_id = id and r.user_id = auth.uid()));
revoke all on public.announcements, public.announcement_recipients from anon, authenticated;
grant select on public.announcements, public.announcement_recipients to authenticated;
grant all on public.announcements, public.announcement_recipients to service_role;
do $$ begin
  begin alter publication supabase_realtime add table public.announcement_recipients; exception when others then null; end;
end $$;

-- ---------- Fichiers : bucket privé, déposés par un admin, lus par les destinataires ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('announcements', 'announcements', false, 20971520, array['application/vnd.android.package-archive', 'application/pdf',
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'application/vnd.apple.pkpass', 'text/plain'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.announcement_file_ok(obj text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_app_admin() or exists (
    select 1 from announcement_recipients r join announcements a on a.id = r.announcement_id
     where r.user_id = auth.uid() and a.files @> jsonb_build_array(jsonb_build_object('p', obj)))
$$;
revoke all on function public.announcement_file_ok(text) from public, anon;
grant execute on function public.announcement_file_ok(text) to authenticated;
drop policy if exists "announcement files read" on storage.objects;
create policy "announcement files read" on storage.objects for select to authenticated
  using (bucket_id = 'announcements' and public.announcement_file_ok(name));
drop policy if exists "announcement files upload" on storage.objects;
create policy "announcement files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'announcements' and public.is_app_admin() and name ~ '^[0-9a-f-]{36}$');
drop policy if exists "announcement files delete" on storage.objects;
create policy "announcement files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'announcements' and public.is_app_admin());

-- ---------- Comptes à qui écrire, avec leur téléphone (d'après leurs connexions en cours) ----------
create or replace function public.admin_users()
returns table (id uuid, display_name text, avatar_url text, android boolean, iphone boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_app_admin() then raise exception 'Réservé aux admins'; end if;
  return query
    select p.id, p.display_name, p.avatar_url,
           coalesce(bool_or(s.user_agent ~* 'android'), false),
           coalesce(bool_or(s.user_agent ~* 'iphone|ipad|ipod'), false)
      from profiles p left join auth.sessions s on s.user_id = p.id
     where p.deleted_at is null
     group by p.id, p.display_name, p.avatar_url
     order by lower(p.display_name);
end $$;
revoke all on function public.admin_users() from public, anon;
grant execute on function public.admin_users() to authenticated;

-- Fichiers de `f` qui ne servent plus à aucune annonce (à effacer du stockage par l'appli)
create or replace function public.announcement_unused(f jsonb)
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct x->>'p'), '{}') from jsonb_array_elements(f) x
   where not exists (select 1 from announcements a where a.files @> jsonb_build_array(jsonb_build_object('p', x->>'p')))
$$;
revoke all on function public.announcement_unused(jsonb) from public, anon, authenticated;

-- ---------- Envoyer (p_test : à moi seul). Même id renvoyé deux fois = une seule annonce ----------
create or replace function public.send_announcement(p_id uuid, p_title text, p_body text, p_files jsonb, p_to uuid[], p_target text, p_test boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); secret text; f jsonb; n int; old jsonb; files jsonb := coalesce(p_files, '[]');
begin
  if not public.is_app_admin() then raise exception 'Réservé aux admins'; end if;
  if jsonb_typeof(files) <> 'array' or jsonb_array_length(files) > 5 then raise exception '5 fichiers maximum'; end if;
  for f in select * from jsonb_array_elements(files) loop
    if coalesce(f->>'p', '') !~ '^[0-9a-f-]{36}$' or char_length(coalesce(f->>'n', '')) not between 1 and 120
       or not exists (select 1 from storage.objects o where o.bucket_id = 'announcements' and o.name = f->>'p') then
      raise exception 'Fichier joint introuvable';
    end if;
  end loop;
  insert into announcements (id, author_id, title, body, files, target, test)
  values (p_id, me, trim(p_title), trim(coalesce(p_body, '')), files, p_target, p_test) on conflict (id) do nothing;
  if not found then
    return jsonb_build_object('sent', (select count(*) from announcement_recipients where announcement_id = p_id), 'unused', '[]'::jsonb);
  end if;
  insert into announcement_recipients (announcement_id, user_id)
  select p_id, p.id from profiles p
   where p.deleted_at is null and p.id = any(case when p_test then array[me] else p_to end);
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Aucun destinataire'; end if;
  -- mes anciens tests n'ont plus d'intérêt
  with gone as (delete from announcements a where a.test and a.author_id = me and a.id <> p_id returning a.files)
  select coalesce(jsonb_agg(x), '[]') into old from gone, jsonb_array_elements(gone.files) x;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is not null then
    perform net.http_post(
      url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
      body := jsonb_build_object('event', 'announcement', 'announcement_id', p_id),
      timeout_milliseconds := 15000);
  end if;
  return jsonb_build_object('sent', n, 'unused', to_jsonb(public.announcement_unused(old)));
end $$;
revoke all on function public.send_announcement(uuid, text, text, jsonb, uuid[], text, boolean) from public, anon;
grant execute on function public.send_announcement(uuid, text, text, jsonb, uuid[], text, boolean) to authenticated;

-- ---------- Supprimer une annonce chez tout le monde ; renvoie les fichiers à effacer ----------
create or replace function public.delete_announcement(p_id uuid)
returns text[] language plpgsql security definer set search_path = public as $$
declare f jsonb;
begin
  if not public.is_app_admin() then raise exception 'Réservé aux admins'; end if;
  delete from announcements where id = p_id returning files into f;
  return public.announcement_unused(coalesce(f, '[]'));
end $$;
revoke all on function public.delete_announcement(uuid) from public, anon;
grant execute on function public.delete_announcement(uuid) to authenticated;

-- ---------- Conv ouverte : mes annonces sont lues ----------
create or replace function public.read_announcements()
returns void language sql security definer set search_path = public as $$
  update announcement_recipients set read_at = now() where user_id = auth.uid() and read_at is null
$$;
revoke all on function public.read_announcements() from public, anon;
grant execute on function public.read_announcements() to authenticated;

-- ---------- Historique admin : combien de destinataires, combien ont lu ----------
create or replace function public.admin_announcements()
returns table (id uuid, title text, target text, test boolean, created_at timestamptz, sent bigint, seen bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_app_admin() then raise exception 'Réservé aux admins'; end if;
  return query
    select a.id, a.title, a.target, a.test, a.created_at, count(r.user_id), count(r.read_at)
      from announcements a left join announcement_recipients r on r.announcement_id = a.id
     group by a.id order by a.created_at desc limit 20;
end $$;
revoke all on function public.admin_announcements() from public, anon;
grant execute on function public.admin_announcements() to authenticated;
