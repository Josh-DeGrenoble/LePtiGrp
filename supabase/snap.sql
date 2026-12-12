-- =====================================================================
-- LePtiGrp - photos et vidéos « façon Snap » + vidéos et fichiers dans le chat. Relançable sans risque.
-- À lancer après media.sql (et security2.sql si déjà lancé : rien à relancer ensuite).
--
-- messages.media_kind : 'photo' | 'video' | 'file' (null = ancien message ou texte).
-- messages.snap : photo/vidéo envoyée « en caché » (choix de l'expéditeur, 12/12). Chez les autres, elle n'apparaît
--   pas dans le chat tant qu'ils ne l'ont pas ouverte (bouton photo du chat ou de l'accueil) ; ensuite elle s'affiche
--   normalement. Les photos envoyées normalement (snap = false) s'affichent tout de suite.
-- media_views : qui a ouvert quelle photo/vidéo (chacun ne voit que ses propres lignes).
-- Bucket « media » : 50 Mo par fichier (vidéos), toujours des fichiers chiffrés uniquement.
-- =====================================================================

alter table public.messages add column if not exists media_kind text;
alter table public.messages drop constraint if exists messages_media_kind_check;
alter table public.messages add constraint messages_media_kind_check
  check (media_kind is null or media_kind in ('photo', 'video', 'file'));
alter table public.messages add column if not exists snap boolean not null default false;
drop index if exists public.messages_snap_idx;
create index if not exists messages_snap2_idx on public.messages (conversation_id, created_at)
  where snap and deleted_at is null;

update storage.buckets set file_size_limit = 52428800 where id = 'media';

create table if not exists public.media_views (
  message_id bigint not null references public.messages on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  seen_at    timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index if not exists media_views_user_idx on public.media_views (user_id);
alter table public.media_views enable row level security;
drop policy if exists "media_views own" on public.media_views;
create policy "media_views own" on public.media_views for select to authenticated using (user_id = auth.uid());
revoke all on public.media_views from anon, authenticated;
grant select on public.media_views to authenticated;
grant all on public.media_views to service_role;

-- Ouvertes : on note celles des convs dont je suis membre (le reste est ignoré sans erreur)
create or replace function public.mark_media_seen(ids bigint[])
returns void language sql security definer set search_path = public as $$
  insert into media_views (message_id, user_id)
  select m.id, auth.uid() from messages m
   where m.id = any(ids[1:200]) and m.snap and public.is_member(m.conversation_id)
  on conflict do nothing
$$;

-- Photos / vidéos cachées des autres pas encore ouvertes (30 derniers jours), de la plus ancienne à la plus récente.
-- conv null = toutes mes conversations (bouton sur la liste des discussions).
create or replace function public.unseen_media(conv uuid default null)
returns setof public.messages language sql stable security invoker set search_path = public as $$
  select m.* from messages m
  join members mb on mb.conversation_id = m.conversation_id and mb.user_id = auth.uid()
  where m.snap and m.has_media and m.deleted_at is null
    and m.author_id is distinct from auth.uid()
    and (conv is null or m.conversation_id = conv)
    and (mb.hidden_at is null or m.created_at > mb.hidden_at)
    and m.created_at > now() - interval '30 days'
    and not exists (select 1 from media_views v where v.message_id = m.id and v.user_id = auth.uid())
  order by m.created_at
  limit 300
$$;

revoke all on function public.mark_media_seen(bigint[]) from public, anon;
revoke all on function public.unseen_media(uuid) from public, anon;
grant execute on function public.mark_media_seen(bigint[]) to authenticated;
grant execute on function public.unseen_media(uuid) to authenticated;
