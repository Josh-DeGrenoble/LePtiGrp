-- =====================================================================
-- LePtiGrp - INSTALLATION COMPLÈTE (fichier généré, ne pas modifier à la main)
-- Généré par scripts/build-install.mjs à partir des fichiers de supabase/.
-- Relançable sans risque : à coller en entier dans Supabase > SQL Editor > Run.
-- Prérequis : extensions pg_cron et pg_net activées (Database > Extensions),
-- secret push_secret dans le Vault (voir README). Ensuite : lancer check.sql.
-- =====================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Tout ou rien : une erreur annule tout le fichier (pas de base à moitié modifiée).
begin;

-- #####################################################################
-- schema.sql
-- #####################################################################
do $install$ begin
  if to_regclass('public.profiles') is null then
    execute $schema$
-- =====================================================================
-- LePtiGrp - schéma V1 (chat)
-- À coller dans Supabase > SQL Editor > New query > Run
-- =====================================================================

-- ---------- Tables ----------------------------------------------------

create table public.profiles (
  id            uuid primary key references auth.users on delete cascade,
  display_name  text not null,
  avatar_url    text,
  friend_code   char(5) not null unique,
  created_at    timestamptz not null default now()
);

create table public.friendships (
  user_id    uuid not null references public.profiles on delete cascade,
  friend_id  uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);

create table public.tags (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references public.profiles on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 30),
  color      text not null default '#2563eb',
  created_at timestamptz not null default now(),
  unique (owner_id, name)
);

create table public.friend_tags (
  tag_id    uuid not null references public.tags on delete cascade,
  friend_id uuid not null references public.profiles on delete cascade,
  primary key (tag_id, friend_id)
);

create table public.conversations (
  id                     uuid primary key default gen_random_uuid(),
  is_group               boolean not null default true,
  name                   text,
  avatar_url             text,
  everyone_admin         boolean not null default false, -- "Tout le monde admin ?"
  admins_manage_pins     boolean not null default true,  -- "Peuvent gérer les msg importants"
  admins_manage_members  boolean not null default false, -- "Peuvent exclure/inviter des membres"
  created_by             uuid references public.profiles on delete set null,
  created_at             timestamptz not null default now(),
  last_message_at        timestamptz not null default now()
);

create table public.members (
  conversation_id  uuid not null references public.conversations on delete cascade,
  user_id          uuid not null references public.profiles on delete cascade,
  role             text not null default 'member' check (role in ('super_admin','admin','member')),
  is_favorite      boolean not null default false,
  notify_all       boolean not null default true,
  notify_mentions  boolean not null default true,
  notify_pins      boolean not null default true,
  hidden_at        timestamptz,  -- "supprimer la conversation" (masquée pour moi)
  last_read_at     timestamptz not null default now(),
  joined_at        timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index on public.members (user_id);

create table public.messages (
  id               bigint generated always as identity primary key,
  conversation_id  uuid not null references public.conversations on delete cascade,
  author_id        uuid references public.profiles on delete set null default auth.uid(),
  content          text not null check (length(content) between 1 and 4000),
  mentions         uuid[] not null default '{}',
  mention_all      boolean not null default false,
  pinned_at        timestamptz,
  pinned_until     timestamptz,  -- null + pinned_at non null = épinglé sans limite
  pinned_by        uuid references public.profiles on delete set null,
  created_at       timestamptz not null default now()
);
create index on public.messages (conversation_id, created_at desc);

-- ---------- Helpers ---------------------------------------------------

create or replace function public.is_member(conv uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where conversation_id = conv and user_id = auth.uid());
$$;

-- Rôle effectif ("tout le monde admin" transforme les membres en admins)
create or replace function public.my_role(conv uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when m.role = 'member' and c.everyone_admin then 'admin'
    else m.role end
  from members m join conversations c on c.id = m.conversation_id
  where m.conversation_id = conv and m.user_id = auth.uid();
$$;

create or replace function public.can_manage_pins(conv uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select case public.my_role(conv)
       when 'super_admin' then true
       when 'admin' then c.admins_manage_pins or not c.is_group
       else not c.is_group end
     from conversations c where c.id = conv), false);
$$;

create or replace function public.can_manage_members(conv uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select c.is_group and case public.my_role(conv)
       when 'super_admin' then true
       when 'admin' then c.admins_manage_members
       else false end
     from conversations c where c.id = conv), false);
$$;

create or replace function public.shares_conversation(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from members a join members b on a.conversation_id = b.conversation_id
    where a.user_id = auth.uid() and b.user_id = other);
$$;

create or replace function public.is_friend(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from friendships where user_id = auth.uid() and friend_id = other);
$$;

-- ---------- Création du profil à l'inscription ------------------------

create or replace function public.random_avatar()
returns text language sql volatile as $$
  select (array['emoji:🦊:#fde68a','emoji:🐼:#bbf7d0','emoji:🐸:#bfdbfe','emoji:🦁:#fbcfe8','emoji:🐙:#ddd6fe','emoji:🦄:#fed7aa','emoji:🐧:#a5f3fc','emoji:🐨:#fecaca','emoji:🦉:#fde68a','emoji:🐢:#bbf7d0','emoji:🐝:#bfdbfe','emoji:🦖:#fbcfe8','emoji:👾:#ddd6fe','emoji:🤖:#fed7aa','emoji:👻:#a5f3fc','emoji:🌵:#fecaca','emoji:🍕:#fde68a','emoji:🎸:#bbf7d0','emoji:🚀:#bfdbfe','emoji:⚡:#fbcfe8'])[1 + floor(random() * 20)::int];
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare code text;
begin
  loop
    code := lpad((floor(random() * 100000))::int::text, 5, '0');
    exit when not exists (select 1 from profiles where friend_code = code);
  end loop;
  insert into profiles (id, display_name, friend_code, avatar_url)
  values (new.id,
          coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), split_part(new.email, '@', 1)),
          code, public.random_avatar());
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

-- Date du dernier message sur la conversation
create or replace function public.touch_conversation()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update conversations set last_message_at = new.created_at where id = new.conversation_id;
  return new;
end $$;

create trigger on_message_insert
  after insert on public.messages for each row execute function public.touch_conversation();

-- ---------- RLS -------------------------------------------------------

alter table public.profiles      enable row level security;
alter table public.friendships   enable row level security;
alter table public.tags          enable row level security;
alter table public.friend_tags   enable row level security;
alter table public.conversations enable row level security;
alter table public.members       enable row level security;
alter table public.messages      enable row level security;

-- profils : moi, mes amis, et les gens avec qui je partage une conv
create policy "profiles read" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_friend(id) or public.shares_conversation(id));
create policy "profiles update self" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.profiles from authenticated;
grant update (display_name, avatar_url) on public.profiles to authenticated;

create policy "friendships read" on public.friendships for select to authenticated
  using (user_id = auth.uid());

create policy "tags owner" on public.tags for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy "friend_tags owner" on public.friend_tags for all to authenticated
  using (exists (select 1 from public.tags t where t.id = tag_id and t.owner_id = auth.uid()))
  with check (exists (select 1 from public.tags t where t.id = tag_id and t.owner_id = auth.uid())
              and public.is_friend(friend_id));

create policy "conversations read" on public.conversations for select to authenticated
  using (public.is_member(id));

create policy "members read" on public.members for select to authenticated
  using (public.is_member(conversation_id));
create policy "members update self" on public.members for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke update on public.members from authenticated;
grant update (is_favorite, notify_all, notify_mentions, notify_pins, hidden_at, last_read_at)
  on public.members to authenticated;

create policy "messages read" on public.messages for select to authenticated
  using (public.is_member(conversation_id));
create policy "messages insert" on public.messages for insert to authenticated
  with check (author_id = auth.uid() and public.is_member(conversation_id)
              and pinned_at is null and pinned_until is null and pinned_by is null);

-- ---------- RPC : amis ------------------------------------------------

create or replace function public.add_friend_by_code(code text)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare p profiles;
begin
  select * into p from profiles where friend_code = trim(code);
  if p.id is null then raise exception 'Code inconnu'; end if;
  if p.id = auth.uid() then raise exception 'C''est ton propre code'; end if;
  insert into friendships (user_id, friend_id) values (auth.uid(), p.id), (p.id, auth.uid())
  on conflict do nothing;
  return p;
end $$;

create or replace function public.remove_friend(friend uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from friendships where (user_id = auth.uid() and friend_id = friend)
                             or (user_id = friend and friend_id = auth.uid());
  delete from friend_tags ft using tags t
   where ft.tag_id = t.id and t.owner_id = auth.uid() and ft.friend_id = friend;
end $$;

-- ---------- RPC : conversations ---------------------------------------

-- Ouvre (ou crée) la conversation privée avec un ami
create or replace function public.get_or_create_dm(friend uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare conv uuid;
begin
  if not public.is_friend(friend) then raise exception 'Pas dans tes amis'; end if;
  select c.id into conv from conversations c
    join members a on a.conversation_id = c.id and a.user_id = auth.uid()
    join members b on b.conversation_id = c.id and b.user_id = friend
   where not c.is_group limit 1;
  if conv is null then
    insert into conversations (is_group, created_by) values (false, auth.uid()) returning id into conv;
    insert into members (conversation_id, user_id, role)
      values (conv, auth.uid(), 'super_admin'), (conv, friend, 'super_admin');
  else
    update members set hidden_at = null where conversation_id = conv and user_id = auth.uid();
  end if;
  return conv;
end $$;

create or replace function public.create_group(group_name text, member_ids uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare conv uuid; m uuid;
begin
  if coalesce(trim(group_name), '') = '' then raise exception 'Nom du groupe requis'; end if;
  insert into conversations (is_group, name, created_by) values (true, trim(group_name), auth.uid())
    returning id into conv;
  insert into members (conversation_id, user_id, role) values (conv, auth.uid(), 'super_admin');
  foreach m in array coalesce(member_ids, '{}') loop
    if public.is_friend(m) then
      insert into members (conversation_id, user_id) values (conv, m) on conflict do nothing;
    end if;
  end loop;
  return conv;
end $$;

create or replace function public.update_group(conv uuid, group_name text,
  p_everyone_admin boolean, p_admins_manage_pins boolean, p_admins_manage_members boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.my_role(conv) is distinct from 'super_admin' then raise exception 'Réservé au super admin'; end if;
  update conversations set
    name = coalesce(nullif(trim(group_name), ''), name),
    everyone_admin = p_everyone_admin,
    admins_manage_pins = p_admins_manage_pins,
    admins_manage_members = p_admins_manage_members
  where id = conv and is_group;
end $$;

create or replace function public.add_members(conv uuid, member_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
declare m uuid;
begin
  if not public.can_manage_members(conv) then raise exception 'Tu ne peux pas inviter'; end if;
  foreach m in array member_ids loop
    if public.is_friend(m) then
      insert into members (conversation_id, user_id) values (conv, m)
      on conflict (conversation_id, user_id) do nothing;
    end if;
  end loop;
end $$;

create or replace function public.remove_member(conv uuid, member uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_manage_members(conv) then raise exception 'Tu ne peux pas exclure'; end if;
  if (select role from members where conversation_id = conv and user_id = member) = 'super_admin'
     and public.my_role(conv) <> 'super_admin' then
    raise exception 'Impossible d''exclure un super admin';
  end if;
  delete from members where conversation_id = conv and user_id = member;
end $$;

create or replace function public.set_member_role(conv uuid, member uuid, new_role text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.my_role(conv) is distinct from 'super_admin' then raise exception 'Réservé au super admin'; end if;
  if member = auth.uid() then raise exception 'Tu ne peux pas changer ton propre rôle'; end if;
  update members set role = new_role where conversation_id = conv and user_id = member;
end $$;

create or replace function public.leave_conversation(conv uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from members where conversation_id = conv and user_id = auth.uid();
  if not exists (select 1 from members where conversation_id = conv) then
    delete from conversations where id = conv;
  elsif not exists (select 1 from members where conversation_id = conv and role = 'super_admin') then
    -- on promeut le plus ancien membre
    update members set role = 'super_admin'
     where (conversation_id, user_id) = (
       select conversation_id, user_id from members where conversation_id = conv
        order by joined_at limit 1);
  end if;
end $$;

-- Liste de mes conversations (avec dernier message et nom calculé pour les convs privées)
create or replace function public.my_conversations()
returns table (
  id uuid, is_group boolean, name text, avatar_url text, other_user_id uuid,
  is_favorite boolean, notify_all boolean, notify_mentions boolean, notify_pins boolean,
  last_message_at timestamptz, last_content text, last_author text, unread int)
language sql stable security definer set search_path = public as $$
  select c.id, c.is_group,
         case when c.is_group then c.name else op.display_name end,
         case when c.is_group then c.avatar_url else op.avatar_url end,
         op.id,
         m.is_favorite, m.notify_all, m.notify_mentions, m.notify_pins,
         c.last_message_at, lm.content, la.display_name,
         (select count(*)::int from messages x where x.conversation_id = c.id
             and x.created_at > m.last_read_at and x.author_id <> auth.uid())
    from members m
    join conversations c on c.id = m.conversation_id
    left join lateral (
      select p.* from members o join profiles p on p.id = o.user_id
       where not c.is_group and o.conversation_id = c.id and o.user_id <> auth.uid() limit 1) op on true
    left join lateral (
      select * from messages x where x.conversation_id = c.id
         and (m.hidden_at is null or x.created_at > m.hidden_at)
       order by x.created_at desc limit 1) lm on true
    left join profiles la on la.id = lm.author_id
   where m.user_id = auth.uid()
     and (m.hidden_at is null or c.last_message_at > m.hidden_at)
   order by m.is_favorite desc, c.last_message_at desc;
$$;

-- ---------- RPC : messages --------------------------------------------

create or replace function public.pin_message(msg bigint, until timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare conv uuid;
begin
  select conversation_id into conv from messages where id = msg;
  if not public.can_manage_pins(conv) then raise exception 'Tu ne peux pas épingler'; end if;
  update messages set pinned_at = now(), pinned_until = until, pinned_by = auth.uid() where id = msg;
end $$;

create or replace function public.unpin_message(msg bigint)
returns void language plpgsql security definer set search_path = public as $$
declare conv uuid;
begin
  select conversation_id into conv from messages where id = msg;
  if not public.can_manage_pins(conv) then raise exception 'Tu ne peux pas désépingler'; end if;
  update messages set pinned_at = null, pinned_until = null, pinned_by = null where id = msg;
end $$;

create or replace function public.unpin_all(conv uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_manage_pins(conv) then raise exception 'Tu ne peux pas désépingler'; end if;
  update messages set pinned_at = null, pinned_until = null, pinned_by = null
   where conversation_id = conv and pinned_at is not null;
end $$;

create or replace function public.delete_message(msg bigint)
returns void language plpgsql security definer set search_path = public as $$
declare m messages;
begin
  select * into m from messages where id = msg;
  if m.author_id = auth.uid()
     or (public.my_role(m.conversation_id) in ('admin','super_admin')
         and (select is_group from conversations where id = m.conversation_id)) then
    delete from messages where id = msg;
  else
    raise exception 'Tu ne peux supprimer que tes messages';
  end if;
end $$;

-- ---------- Droits ---------------------------------------------------

-- Droits d'accès de l'appli aux tables (la sécurité ligne par ligne reste assurée par les règles RLS).
-- Nécessaire sur les projets Supabase qui n'exposent pas automatiquement les nouvelles tables.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- Colonnes modifiables uniquement
revoke update on public.profiles, public.members from authenticated;
grant update (display_name, avatar_url) on public.profiles to authenticated;
grant update (is_favorite, notify_all, notify_mentions, notify_pins, hidden_at, last_read_at) on public.members to authenticated;

-- ---------- Temps réel ------------------------------------------------

alter publication supabase_realtime add table public.messages, public.members, public.conversations;
$schema$;
  end if;
end $install$;


-- #####################################################################
-- permissions.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - droits configurables des groupes
-- Chaque action a un niveau : 'all' (tout le monde), 'admins' (admins + super admins), 'super' (super admins).
-- Le super admin peut toujours tout faire. "Tout le monde admin" reste un raccourci.
-- =====================================================================

alter table public.conversations
  add column if not exists permissions jsonb not null default '{}'::jsonb;

-- Reprise des anciennes options (seulement au premier passage : les colonnes sont ensuite supprimées)
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'conversations' and column_name = 'admins_manage_pins') then
    execute $q$update public.conversations set permissions = jsonb_build_object(
      'pin',    case when admins_manage_pins then 'admins' else 'super' end,
      'invite', case when admins_manage_members then 'admins' else 'super' end,
      'kick',   case when admins_manage_members then 'admins' else 'super' end)
    where permissions = '{}'::jsonb$q$;
  end if;
end $$;

alter table public.conversations drop column if exists admins_manage_pins;
alter table public.conversations drop column if exists admins_manage_members;

-- Niveaux par défaut (identiques côté appli : src/lib/permissions.ts)
create or replace function public.default_permission(action text)
returns text language sql immutable as $$
  select case action
    when 'write' then 'all' when 'mention_all' then 'all' when 'pin' then 'all'
    when 'delete_others' then 'admins' when 'invite' then 'all' when 'kick' then 'admins'
    when 'edit_info' then 'admins' when 'manage_admins' then 'super' else 'super' end;
$$;

-- Ai-je le droit de faire `action` dans cette conversation ?
create or replace function public.can(conv uuid, action text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare c conversations; r text; lvl text;
begin
  select * into c from conversations where id = conv;
  r := public.my_role(conv);
  if c.id is null or r is null then return false; end if;
  -- conversation privée : on peut écrire, mentionner et épingler, rien d'autre
  if not c.is_group then return action in ('write', 'mention_all', 'pin'); end if;
  if r = 'super_admin' then return true; end if;
  lvl := coalesce(c.permissions->>action, public.default_permission(action));
  return lvl = 'all' or (lvl = 'admins' and r = 'admin');
end $$;

-- Anciennes fonctions, branchées sur les nouveaux droits
create or replace function public.can_manage_pins(conv uuid)
returns boolean language sql stable security definer set search_path = public as $$ select public.can(conv, 'pin') $$;
create or replace function public.can_manage_members(conv uuid)
returns boolean language sql stable security definer set search_path = public as $$ select public.can(conv, 'invite') $$;

-- Écriture : droit "write", et "mention_all" pour @tous
drop policy if exists "messages insert" on public.messages;
create policy "messages insert" on public.messages for insert to authenticated
  with check (author_id = auth.uid() and public.can(conversation_id, 'write')
              and (not mention_all or public.can(conversation_id, 'mention_all'))
              and pinned_at is null and pinned_until is null and pinned_by is null);

create or replace function public.delete_message(msg bigint)
returns void language plpgsql security definer set search_path = public as $$
declare m messages;
begin
  select * into m from messages where id = msg;
  if m.author_id = auth.uid() or public.can(m.conversation_id, 'delete_others') then
    delete from messages where id = msg;
  else
    raise exception 'Tu ne peux supprimer que tes messages';
  end if;
end $$;

create or replace function public.add_members(conv uuid, member_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
declare m uuid;
begin
  if not public.can(conv, 'invite') then raise exception 'Tu ne peux pas inviter'; end if;
  foreach m in array member_ids loop
    if public.is_friend(m) then
      insert into members (conversation_id, user_id) values (conv, m) on conflict do nothing;
    end if;
  end loop;
end $$;

create or replace function public.remove_member(conv uuid, member uuid)
returns void language plpgsql security definer set search_path = public as $$
declare target text;
begin
  if not public.can(conv, 'kick') then raise exception 'Tu ne peux pas exclure'; end if;
  select role into target from members where conversation_id = conv and user_id = member;
  -- seul un super admin peut exclure un admin ou un super admin
  if target <> 'member' and public.my_role(conv) <> 'super_admin' then
    raise exception 'Seul un super admin peut exclure un admin';
  end if;
  delete from members where conversation_id = conv and user_id = member;
end $$;

create or replace function public.set_member_role(conv uuid, member uuid, new_role text)
returns void language plpgsql security definer set search_path = public as $$
declare target text; me_role text := public.my_role(conv);
begin
  -- non-membre : my_role() vaut NULL et « NULL <> 'super_admin' » sautait tout le contrôle (audit 26/11)
  if me_role is null then raise exception 'Tu ne fais pas partie de ce groupe'; end if;
  if new_role not in ('super_admin', 'admin', 'member') then raise exception 'Rôle inconnu'; end if;
  if member = auth.uid() then raise exception 'Tu ne peux pas changer ton propre rôle'; end if;
  select role into target from members where conversation_id = conv and user_id = member;
  if target is null then raise exception 'Cette personne ne fait pas partie du groupe'; end if;
  if me_role <> 'super_admin' then
    if not public.can(conv, 'manage_admins') then raise exception 'Tu ne peux pas gérer les admins'; end if;
    if new_role = 'super_admin' or target = 'super_admin' then raise exception 'Réservé au super admin'; end if;
  end if;
  update members set role = new_role where conversation_id = conv and user_id = member;
end $$;

-- Nom et photo du groupe : droit "edit_info"
create or replace function public.update_group_info(conv uuid, group_name text, group_avatar text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can(conv, 'edit_info') then raise exception 'Tu ne peux pas modifier le groupe'; end if;
  update conversations set
    name = coalesce(nullif(trim(group_name), ''), name),
    avatar_url = group_avatar
  where id = conv and is_group;
end $$;

-- Réglages des droits : super admin uniquement
drop function if exists public.update_group(uuid, text, boolean, boolean, boolean);
create or replace function public.update_group_settings(conv uuid, p_everyone_admin boolean, p_permissions jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.my_role(conv) is distinct from 'super_admin' then raise exception 'Réservé au super admin'; end if;
  update conversations set everyone_admin = p_everyone_admin, permissions = p_permissions
  where id = conv and is_group;
end $$;

grant execute on all functions in schema public to authenticated;

-- Fonctions internes (cron) et colonnes figées des outils : à refermer après le « grant » ci-dessus (voir security.sql)
do $$
declare f text;
begin
  foreach f in array array['public.send_due_reminders()', 'public.check_usage()', 'public.usage_now()',
                         'public.log_activity(uuid, text, uuid, text, text)', 'public.purge_media(uuid)'] loop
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
end $$;


-- #####################################################################
-- random-avatar.sql
-- #####################################################################
-- Avatar aléatoire (parmi les avatars originaux de l'appli) à la création du compte.
-- Liste identique à PRESET_AVATARS dans src/lib/avatars.ts
create or replace function public.random_avatar()
returns text language sql volatile as $$
  select (array['emoji:🦊:#fde68a','emoji:🐼:#bbf7d0','emoji:🐸:#bfdbfe','emoji:🦁:#fbcfe8','emoji:🐙:#ddd6fe','emoji:🦄:#fed7aa','emoji:🐧:#a5f3fc','emoji:🐨:#fecaca','emoji:🦉:#fde68a','emoji:🐢:#bbf7d0','emoji:🐝:#bfdbfe','emoji:🦖:#fbcfe8','emoji:👾:#ddd6fe','emoji:🤖:#fed7aa','emoji:👻:#a5f3fc','emoji:🌵:#fecaca','emoji:🍕:#fde68a','emoji:🎸:#bbf7d0','emoji:🚀:#bfdbfe','emoji:⚡:#fbcfe8'])[1 + floor(random() * 20)::int];
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare code text;
begin
  loop
    code := lpad((floor(random() * 100000))::int::text, 5, '0');
    exit when not exists (select 1 from profiles where friend_code = code);
  end loop;
  insert into profiles (id, display_name, friend_code, avatar_url)
  values (new.id,
          coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), split_part(new.email, '@', 1)),
          code, public.random_avatar());
  return new;
end $$;

-- Donne aussi un avatar aux comptes existants qui n'en ont pas
update public.profiles set avatar_url = public.random_avatar() where avatar_url is null;


-- #####################################################################
-- avatars.sql
-- #####################################################################
-- Stockage des photos de profil (bucket public "avatars").
-- Chaque utilisateur ne peut écrire que dans son dossier avatars/<son id>/
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists "avatars insert own" on storage.objects;
drop policy if exists "avatars update own" on storage.objects;
drop policy if exists "avatars delete own" on storage.objects;
create policy "avatars insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars update own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- Lecture de ses propres fichiers (nécessaire à certaines opérations d'envoi)
drop policy if exists "avatars select own" on storage.objects;
create policy "avatars select own" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);


-- #####################################################################
-- push.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - notifications push et envoi hors-ligne
-- Prérequis : avoir lancé le fichier de secret (secret "push_secret" dans le Vault).
-- =====================================================================

-- Identifiant généré par le téléphone : un message renvoyé après une coupure n'est jamais dupliqué
alter table public.messages add column if not exists client_id uuid unique;

-- Abonnements push (un par appareil)
create table if not exists public.push_subscriptions (
  endpoint   text primary key,
  user_id    uuid not null default auth.uid() references public.profiles on delete cascade,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists "push own" on public.push_subscriptions;
create policy "push own" on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- Appel de la fonction d'envoi à chaque nouveau message (épingler un message ne notifie pas : choix de Jo, 24/12)
create extension if not exists pg_net;

create or replace function public.notify_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare secret text;
begin
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is null then return new; end if;
  perform net.http_post(
    url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
    body := jsonb_build_object('event', 'message', 'message_id', new.id)
  );
  return new;
end $$;

drop trigger if exists on_message_push on public.messages;
create trigger on_message_push
  after insert on public.messages
  for each row execute function public.notify_push();

-- Enregistrer l'abonnement de ce téléphone pour moi, même s'il appartenait à un autre compte
-- (plusieurs comptes testés sur le même téléphone : sinon l'abonnement reste à l'ancien compte)
create or replace function public.save_push_subscription(endpoint text, p256dh text, auth text)
returns void language sql security definer set search_path = public as $$
  insert into push_subscriptions (endpoint, user_id, p256dh, auth) values (endpoint, auth.uid(), p256dh, auth)
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth
$$;
revoke all on function public.save_push_subscription(text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;


-- #####################################################################
-- e2ee.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - chiffrement de bout en bout des messages (relançable sans risque)
-- Le serveur ne stocke que des clés PUBLIQUES et des clés de conversation scellées :
-- il ne peut lire aucun message chiffré.
-- =====================================================================

-- ---------- Clés publiques des comptes ---------------------------------
-- Une ligne par clé : un compte qui repart de zéro (phrase perdue) ajoute une ligne, sans effacer l'historique.
-- Les téléphones des amis gardent la liste des clés vues : une nouvelle clé déclenche une alerte.
create table if not exists public.user_keys (
  user_id    uuid not null default auth.uid() references public.profiles on delete cascade,
  sign_pk    text not null,   -- Ed25519 (signature des messages)
  box_pk     text not null,   -- X25519 (réception des clés de conversation)
  created_at timestamptz not null default now(),
  primary key (user_id, sign_pk)
);
alter table public.user_keys enable row level security;
drop policy if exists "keys read" on public.user_keys;
create policy "keys read" on public.user_keys for select to authenticated using (true);
drop policy if exists "keys add" on public.user_keys;
create policy "keys add" on public.user_keys for insert to authenticated with check (user_id = auth.uid());
-- Ni modification ni suppression : l'historique des clés sert à vérifier les anciens messages
revoke update, delete on public.user_keys from authenticated;
grant select, insert on public.user_keys to authenticated;

-- ---------- Sauvegarde des clés du compte ------------------------------
-- Secret du compte chiffré sur le téléphone par une clé tirée du mot de passe (Argon2id).
-- Le serveur ne reçoit jamais le mot de passe lui-même : il ne peut pas ouvrir cette sauvegarde.
create table if not exists public.key_backups (
  user_id    uuid primary key default auth.uid() references public.profiles on delete cascade,
  salt       text not null,
  nonce      text not null,
  box        text not null,
  updated_at timestamptz not null default now()
);
alter table public.key_backups enable row level security;
drop policy if exists "backup own" on public.key_backups;
create policy "backup own" on public.key_backups for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.key_backups to authenticated;

-- ---------- Clés de conversation --------------------------------------
-- Chaque « epoch » = une clé aléatoire, scellée pour chaque membre (keys = {user_id: {pk, k}}),
-- signée par son créateur. Nouvelle epoch à chaque arrivée / départ d'un membre.
create table if not exists public.conv_epochs (
  conversation_id uuid not null references public.conversations on delete cascade,
  epoch           int  not null check (epoch >= 1),
  created_by      uuid not null default auth.uid(),
  signer_pk       text not null,
  keys            jsonb not null,
  sig             text not null,
  created_at      timestamptz not null default now(),
  primary key (conversation_id, epoch)
);
alter table public.conv_epochs enable row level security;
drop policy if exists "epochs read" on public.conv_epochs;
create policy "epochs read" on public.conv_epochs for select to authenticated using (public.is_member(conversation_id));
drop policy if exists "epochs add" on public.conv_epochs;
create policy "epochs add" on public.conv_epochs for insert to authenticated
  with check (created_by = auth.uid() and public.is_member(conversation_id));
revoke update, delete on public.conv_epochs from authenticated;
grant select, insert on public.conv_epochs to authenticated;

-- ---------- Messages chiffrés -----------------------------------------
alter table public.messages add column if not exists epoch int;
alter table public.messages add column if not exists ciphertext text;
alter table public.messages alter column content drop not null;
-- deleted_at (deleted.sql) est déjà dans la contrainte : relancer ce fichier après deleted.sql
-- ne doit pas refuser les messages supprimés (12/12).
alter table public.messages add column if not exists deleted_at timestamptz;
alter table public.messages drop constraint if exists messages_content_check;
alter table public.messages add constraint messages_content_check check (
  (ciphertext is null and content is not null and length(content) between 1 and 4000)
  or (ciphertext is not null and content is null and epoch is not null and client_id is not null and length(ciphertext) <= 24000)
  or (deleted_at is not null and ciphertext is null and content is null)
);

-- Plus aucun nouveau message en clair (sauf la carte d'un sondage, qui ne contient que son titre)
create or replace function public.messages_require_e2ee()
returns trigger language plpgsql as $$
begin
  if new.ciphertext is null and new.poll_id is null then
    raise exception 'Les messages doivent être chiffrés : mets l''appli à jour';
  end if;
  return new;
end $$;
drop trigger if exists messages_require_e2ee on public.messages;
create trigger messages_require_e2ee before insert on public.messages
  for each row execute function public.messages_require_e2ee();

-- Liste des convs : le dernier message est renvoyé chiffré, le téléphone le déchiffre
drop function if exists public.my_conversations();
create function public.my_conversations()
returns table (
  id uuid, is_group boolean, name text, avatar_url text, other_user_id uuid,
  is_favorite boolean, notify_all boolean, notify_mentions boolean, notify_pins boolean,
  last_message_at timestamptz, last_content text, last_author text, unread int,
  last_ciphertext text, last_epoch int, last_author_id uuid, last_client_id uuid)
language sql stable security definer set search_path = public as $$
  select c.id, c.is_group,
         case when c.is_group then c.name else op.display_name end,
         case when c.is_group then c.avatar_url else op.avatar_url end,
         op.id,
         m.is_favorite, m.notify_all, m.notify_mentions, m.notify_pins,
         c.last_message_at, lm.content, la.display_name,
         (select count(*)::int from messages x where x.conversation_id = c.id
             and x.created_at > m.last_read_at and x.author_id <> auth.uid()),
         lm.ciphertext, lm.epoch, lm.author_id, lm.client_id
    from members m
    join conversations c on c.id = m.conversation_id
    left join lateral (
      select p.* from members o join profiles p on p.id = o.user_id
       where not c.is_group and o.conversation_id = c.id and o.user_id <> auth.uid() limit 1) op on true
    left join lateral (
      select * from messages x where x.conversation_id = c.id
         and (m.hidden_at is null or x.created_at > m.hidden_at)
       order by x.created_at desc limit 1) lm on true
    left join profiles la on la.id = lm.author_id
   where m.user_id = auth.uid()
     and (m.hidden_at is null or c.last_message_at > m.hidden_at)
   order by m.is_favorite desc, c.last_message_at desc;
$$;
grant execute on function public.my_conversations() to authenticated;

-- ---------- Facultatif : effacer les anciens messages en clair ----------
-- Les messages d'avant le chiffrement restent lisibles et sont marqués « non chiffré » dans l'appli.
-- Pour les supprimer définitivement (données de test comprises), enlève les deux tirets et relance :
-- delete from public.messages where ciphertext is null and poll_id is null;


-- #####################################################################
-- extras.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - avatars de groupe, retours (bugs / évolutions). Relançable sans risque.
-- Prérequis : schema.sql, random-avatar.sql.
-- =====================================================================

-- Nombre de membres de mes convs : avatar rond à 2, carré arrondi au-delà
create or replace function public.conv_sizes()
returns table (id uuid, members int)
language sql stable security definer set search_path = public as $$
  select m.conversation_id, (select count(*)::int from members x where x.conversation_id = m.conversation_id)
    from members m where m.user_id = auth.uid()
$$;
grant execute on function public.conv_sizes() to authenticated;

-- Nouveau groupe : image par défaut aléatoire
create or replace function public.group_default_avatar()
returns trigger language plpgsql as $$
begin
  if new.is_group and new.avatar_url is null then new.avatar_url := public.random_avatar(); end if;
  return new;
end $$;
drop trigger if exists on_group_avatar on public.conversations;
create trigger on_group_avatar before insert on public.conversations
  for each row execute function public.group_default_avatar();
update public.conversations set avatar_url = public.random_avatar() where is_group and avatar_url is null;

-- ---------- Retours : bugs et idées d'évolution ----------------------
-- Les comptes qui voient et gèrent les retours. On s'y ajoute à la main dans le SQL Editor :
--   insert into public.app_admins select id from auth.users where email = '<ton email>';
create table if not exists public.app_admins (
  user_id uuid primary key references auth.users on delete cascade
);
alter table public.app_admins enable row level security;
drop policy if exists "admins self" on public.app_admins;
create policy "admins self" on public.app_admins for select to authenticated using (user_id = auth.uid());
grant select on public.app_admins to authenticated;

create or replace function public.is_app_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_admins where user_id = auth.uid())
$$;

create table if not exists public.feedback (
  id         bigint generated always as identity primary key,
  user_id    uuid default auth.uid() references public.profiles on delete set null,
  kind       text not null check (kind in ('bug', 'idea')),
  message    text not null check (char_length(message) between 1 and 2000),
  created_at timestamptz not null default now()
);
alter table public.feedback enable row level security;
drop policy if exists "feedback send" on public.feedback;
create policy "feedback send" on public.feedback for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "feedback admin read" on public.feedback;
create policy "feedback admin read" on public.feedback for select to authenticated using (public.is_app_admin());
drop policy if exists "feedback admin delete" on public.feedback;
create policy "feedback admin delete" on public.feedback for delete to authenticated using (public.is_app_admin());
grant select, insert, delete on public.feedback to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- L'admin voit le nom de l'auteur d'un retour
drop policy if exists "profiles admin read" on public.profiles;
create policy "profiles admin read" on public.profiles for select to authenticated using (public.is_app_admin());

-- ---------- Suppression d'un groupe par son super admin ----------------
-- Efface la conv et, par cascade, ses messages, ses membres, ses clés (epochs), ses pense-bêtes,
-- comptes, sondages et rappels liés.
create or replace function public.delete_group(conv uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from conversations where id = conv and is_group) then raise exception 'Groupe introuvable'; end if;
  if public.my_role(conv) is distinct from 'super_admin' then raise exception 'Réservé au super admin'; end if;
  delete from conversations where id = conv;
end $$;
revoke all on function public.delete_group(uuid) from public, anon;
grant execute on function public.delete_group(uuid) to authenticated;


-- #####################################################################
-- account.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - suppression de son propre compte (anonymisation). Relançable sans risque.
-- La fonction se sert de tables créées par des fichiers suivants (calendar, santa, scheduled, circles…) : install.sql les lance tous.
-- =====================================================================
-- Le compte de connexion (auth.users) est supprimé : l'email est libéré, plus aucune connexion possible.
-- Le profil reste, anonymisé en « Compte supprimé », pour que l'historique des autres reste juste :
-- messages, dépenses (soldes inchangés), qui a pris quoi, votes.
-- Les clés publiques E2EE restent aussi (vérifier la signature des anciens messages).
-- Tout le reste part : amis, tags, cercles, sauvegarde des clés privées, push, rappels, messages programmés,
-- outils perso (événements et Père Noël secret compris), conversations quittées.

alter table public.profiles add column if not exists deleted_at timestamptz;
-- Le profil ne disparaît plus avec le compte de connexion
alter table public.profiles drop constraint if exists profiles_id_fkey;

-- Tout le monde peut lire un profil supprimé (il ne contient plus que « Compte supprimé »)
drop policy if exists "profiles deleted read" on public.profiles;
create policy "profiles deleted read" on public.profiles for select to authenticated using (deleted_at is not null);

-- Impossible d'ajouter en ami un compte supprimé (son code ami reste réservé)
create or replace function public.no_deleted_friend()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from profiles where id in (new.user_id, new.friend_id) and deleted_at is not null) then
    raise exception 'Code inconnu';
  end if;
  return new;
end $$;
drop trigger if exists on_friendship_deleted_check on public.friendships;
create trigger on_friendship_deleted_check before insert on public.friendships
  for each row execute function public.no_deleted_friend();

create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  c uuid;
begin
  if me is null then raise exception 'Non connecté'; end if;
  -- lu par guard_tool() (tool_rights.sql) : sans ça, avoir créé un outil dans un groupe empêchait de supprimer son compte
  perform set_config('leptigrp.account', 'on', true);

  -- Père Noël secret pas encore tiré : je ne participe plus (après le tirage, on n'y touche pas : ma cible a un cadeau à recevoir)
  delete from santa_players p using santas s where s.id = p.santa_id and s.drawn_at is null and p.user_id = me;

  -- Groupes et convs : même logique que « Quitter » (promotion d'un super admin, conv vide supprimée)
  for c in select conversation_id from members where user_id = me loop
    perform public.leave_conversation(c);
  end loop;

  -- Outils perso (moi seul) : supprimés
  delete from lists   where conversation_id is null and participants <@ array[me];
  delete from ledgers where conversation_id is null and participants <@ array[me];
  delete from polls   where conversation_id is null and participants <@ array[me];
  delete from events  where conversation_id is null and participants <@ array[me];
  delete from santas  where conversation_id is null and participants <@ array[me];
  -- Outils partagés : je sors des participants, un autre devient propriétaire
  update lists   set participants = array_remove(participants, me) where me = any(participants);
  update ledgers set participants = array_remove(participants, me) where me = any(participants);
  update polls   set participants = array_remove(participants, me) where me = any(participants);
  update events  set participants = array_remove(participants, me) where me = any(participants);
  update santas  set participants = array_remove(participants, me) where me = any(participants);
  update lists l set owner_id = coalesce(l.participants[1],
      (select m.user_id from members m where m.conversation_id = l.conversation_id order by m.joined_at limit 1), owner_id)
   where owner_id = me;
  update ledgers l set owner_id = coalesce(l.participants[1],
      (select m.user_id from members m where m.conversation_id = l.conversation_id order by m.joined_at limit 1), owner_id)
   where owner_id = me;
  update polls l set owner_id = coalesce(l.participants[1],
      (select m.user_id from members m where m.conversation_id = l.conversation_id order by m.joined_at limit 1), owner_id)
   where owner_id = me;
  update events l set owner_id = coalesce(l.participants[1],
      (select m.user_id from members m where m.conversation_id = l.conversation_id order by m.joined_at limit 1), owner_id)
   where owner_id = me;
  update santas l set owner_id = coalesce(l.participants[1],
      (select m.user_id from members m where m.conversation_id = l.conversation_id order by m.joined_at limit 1), owner_id)
   where owner_id = me;

  -- Données personnelles
  delete from friendships where user_id = me or friend_id = me;
  delete from friend_tags where friend_id = me;
  delete from tags where owner_id = me;
  delete from reminders where user_id = me;
  delete from event_reminders where user_id = me;
  delete from scheduled_messages where author_id = me;
  delete from circle_members where user_id = me;
  delete from event_files where owner_id = me and not shared;  -- scellés pour moi seul : illisibles par les autres
  if to_regclass('public.push_subscriptions') is not null then execute 'delete from push_subscriptions where user_id = $1' using me; end if;
  if to_regclass('public.key_backups')        is not null then execute 'delete from key_backups where user_id = $1' using me; end if;

  update profiles set display_name = 'Compte supprimé', avatar_url = null, deleted_at = now() where id = me;
  delete from auth.users where id = me;
  perform set_config('leptigrp.account', '', true);
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;


-- #####################################################################
-- tools.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - outils du menu ▽ : pense-bêtes, comptes, sondages, rappels
-- Prérequis : schema.sql, permissions.sql, push.sql (+ secret "push_secret"), extension pg_cron activée.
-- Peut être relancé sans risque.
--
-- Partage commun aux trois outils :
--   * pour moi seul : conversation_id null, participants = {moi}
--   * pour une conv : conversation_id = la conv (tous ses membres y ont accès)
--   * libre         : conversation_id null, participants = {moi + amis choisis}
-- =====================================================================

create or replace function public.tool_access(conv uuid, participants uuid[])
returns boolean language sql stable security definer set search_path = public as $$
  select case when conv is null then auth.uid() = any(participants) else is_member(conv) end
$$;

-- À la création : je fais partie des participants, qui sont tous mes amis ; ou je suis membre de la conv
create or replace function public.tool_create_ok(owner uuid, conv uuid, participants uuid[])
returns boolean language sql stable security definer set search_path = public as $$
  select owner = auth.uid() and case
    when conv is not null then is_member(conv)
    else auth.uid() = any(participants)
      and coalesce((select bool_and(p = auth.uid() or is_friend(p)) from unnest(participants) p), false)
  end
$$;

-- ---------- Pense-bêtes ----------------------------------------------
create table if not exists public.lists (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references public.profiles on delete cascade,
  conversation_id uuid references public.conversations on delete cascade,
  name            text not null check (char_length(name) between 1 and 40),
  created_at      timestamptz not null default now()
);
alter table public.lists add column if not exists participants uuid[] not null default '{}';
update public.lists set participants = array[owner_id] where participants = '{}';
alter table public.lists alter column participants set default array[auth.uid()];
create index if not exists lists_conv_idx on public.lists (conversation_id);

create table if not exists public.list_items (
  id         bigint generated always as identity primary key,
  list_id    uuid not null references public.lists on delete cascade,
  content    text not null check (char_length(content) between 1 and 100),
  quantity   text check (char_length(quantity) <= 20),
  checked    boolean not null default false,
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now()
);
alter table public.list_items add column if not exists checked_by uuid references public.profiles on delete set null;
-- Tri manuel, catégorie, et type de quantité : « à prendre » (quantity, ex. « 3 kg ») ou « restant » (level, en %)
alter table public.list_items add column if not exists position double precision;
update public.list_items set position = id where position is null;
alter table public.list_items add column if not exists category text check (char_length(category) <= 30);
alter table public.list_items add column if not exists qty_kind text not null default 'take' check (qty_kind in ('take', 'left'));
alter table public.list_items add column if not exists level smallint check (level between 0 and 100);
-- catégories d'une liste, dans l'ordre d'affichage
alter table public.lists add column if not exists categories text[] not null default '{}';
create index if not exists list_items_list_idx on public.list_items (list_id);

-- Qui a coché : rempli automatiquement
create or replace function public.set_checked_by()
returns trigger language plpgsql as $$
begin
  if new.checked is distinct from old.checked then
    new.checked_by := case when new.checked then auth.uid() end;
  end if;
  return new;
end $$;
drop trigger if exists on_item_check on public.list_items;
create trigger on_item_check before update of checked on public.list_items
  for each row execute function public.set_checked_by();

-- Qui prend quoi : chacun coche un élément et peut dire combien il en prend
-- (ex. « 3 saucissons » : Jo en prend 2, Léa 1). La quantité demandée reste sur l'élément.
create table if not exists public.list_claims (
  item_id    bigint not null references public.list_items on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles on delete cascade,
  qty        numeric(8, 2) check (qty > 0),  -- vide = « je m'en occupe »
  created_at timestamptz not null default now(),
  primary key (item_id, user_id)
);
-- anciennes coches -> prises
insert into public.list_claims (item_id, user_id)
  select id, checked_by from public.list_items where checked and checked_by is not null
  on conflict do nothing;

-- ---------- Comptes --------------------------------------------------
create table if not exists public.ledgers (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references public.profiles on delete cascade,
  conversation_id uuid references public.conversations on delete cascade,
  participants    uuid[] not null default array[auth.uid()],
  name            text not null check (char_length(name) between 1 and 40),
  created_at      timestamptz not null default now()
);
create index if not exists ledgers_conv_idx on public.ledgers (conversation_id);

create table if not exists public.expenses (
  id         bigint generated always as identity primary key,
  ledger_id  uuid not null references public.ledgers on delete cascade,
  label      text not null check (char_length(label) between 1 and 60),
  amount     numeric(12, 2) not null check (amount > 0),
  paid_by    uuid not null references public.profiles on delete cascade,
  split      uuid[] not null check (cardinality(split) > 0),  -- entre qui la dépense est partagée
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists expenses_ledger_idx on public.expenses (ledger_id);
-- date et heure de la dépense (par défaut : le moment de l'ajout, modifiable)
alter table public.expenses add column if not exists spent_at timestamptz not null default now();
update public.expenses set spent_at = created_at where spent_at > created_at + interval '1 minute';

-- ---------- Sondages -------------------------------------------------
create table if not exists public.polls (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references public.profiles on delete cascade,
  conversation_id uuid references public.conversations on delete cascade,
  participants    uuid[] not null default array[auth.uid()],
  question        text not null check (char_length(question) between 1 and 200),
  options         text[] not null check (cardinality(options) between 2 and 31),
  multiple        boolean not null default false,  -- plusieurs réponses possibles
  created_at      timestamptz not null default now()
);
create index if not exists polls_conv_idx on public.polls (conversation_id);

create table if not exists public.poll_votes (
  poll_id uuid not null references public.polls on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  option  smallint not null,
  primary key (poll_id, user_id, option)
);

-- Jusqu'à 31 réponses (sondage de dates sur un mois)
-- (poll_types.sql : un sondage par note / texte n'a pas de choix)
alter table public.polls add column if not exists kind text not null default 'choice';
alter table public.polls drop constraint if exists polls_options_check;
alter table public.polls add constraint polls_options_check check (cardinality(options) <= 31 and (kind <> 'choice' or cardinality(options) >= 2));

-- Un sondage créé pour une conv apparaît aussi comme message votable dans le chat
alter table public.messages add column if not exists poll_id uuid references public.polls on delete cascade;

-- ---------- Accès (RLS) ----------------------------------------------
create or replace function public.can_access_list(l uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select tool_access(conversation_id, participants) from lists where id = l), false)
$$;
create or replace function public.can_access_ledger(l uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select tool_access(conversation_id, participants) from ledgers where id = l), false)
$$;
create or replace function public.can_access_poll(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select tool_access(conversation_id, participants) from polls where id = p), false)
$$;

do $$
declare t text;
begin
  foreach t in array array['lists', 'ledgers', 'polls'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%s read" on public.%I', t, t);
    execute format('create policy "%s read" on public.%I for select to authenticated using (public.tool_access(conversation_id, participants))', t, t);
    execute format('drop policy if exists "%s create" on public.%I', t, t);
    execute format('create policy "%s create" on public.%I for insert to authenticated with check (public.tool_create_ok(owner_id, conversation_id, participants))', t, t);
    execute format('drop policy if exists "%s edit" on public.%I', t, t);
    execute format('create policy "%s edit" on public.%I for update to authenticated using (public.tool_access(conversation_id, participants)) with check (public.tool_access(conversation_id, participants))', t, t);
    execute format('drop policy if exists "%s delete" on public.%I', t, t);
    execute format('create policy "%s delete" on public.%I for delete to authenticated using (public.tool_access(conversation_id, participants))', t, t);
  end loop;
end $$;

alter table public.list_items enable row level security;
drop policy if exists "items all" on public.list_items;
create policy "items all" on public.list_items for all to authenticated
  using (public.can_access_list(list_id)) with check (public.can_access_list(list_id));

create or replace function public.can_access_item(i bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select can_access_list(list_id) from list_items where id = i), false)
$$;
alter table public.list_claims enable row level security;
drop policy if exists "claims read" on public.list_claims;
create policy "claims read" on public.list_claims for select to authenticated using (public.can_access_item(item_id));
drop policy if exists "claims own" on public.list_claims;
create policy "claims own" on public.list_claims for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.can_access_item(item_id));

alter table public.expenses enable row level security;
drop policy if exists "expenses all" on public.expenses;
create policy "expenses all" on public.expenses for all to authenticated
  using (public.can_access_ledger(ledger_id)) with check (public.can_access_ledger(ledger_id));

alter table public.poll_votes enable row level security;
drop policy if exists "votes read" on public.poll_votes;
create policy "votes read" on public.poll_votes for select to authenticated using (public.can_access_poll(poll_id));
drop policy if exists "votes own" on public.poll_votes;
create policy "votes own" on public.poll_votes for insert to authenticated
  with check (user_id = auth.uid() and public.can_access_poll(poll_id));
drop policy if exists "votes remove" on public.poll_votes;
create policy "votes remove" on public.poll_votes for delete to authenticated using (user_id = auth.uid());

-- Je vois le profil des gens avec qui je partage un outil (même s'ils ne sont pas mes amis)
create or replace function public.shares_tool(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from lists   where conversation_id is null and auth.uid() = any(participants) and other = any(participants))
      or exists (select 1 from ledgers where conversation_id is null and auth.uid() = any(participants) and other = any(participants))
      or exists (select 1 from polls   where conversation_id is null and auth.uid() = any(participants) and other = any(participants))
$$;
drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_friend(id) or public.shares_conversation(id) or public.shares_tool(id));

grant select, insert, update, delete on public.list_items, public.list_claims, public.expenses, public.poll_votes to authenticated;
-- Outils : seuls le nom (et les catégories) sont modifiables ; propriétaire, conv et participants sont figés
grant select, insert, delete on public.lists, public.ledgers, public.polls to authenticated;
revoke update on public.lists, public.ledgers, public.polls from authenticated;
grant update (name, categories) on public.lists to authenticated;
grant update (name) on public.ledgers to authenticated;
grant update (question) on public.polls to authenticated;
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'lists' and column_name = 'ledger_id') then
    grant update (ledger_id) on public.lists to authenticated;  -- liste liée à un compte (activity.sql)
  end if;
end $$;
grant usage, select on all sequences in schema public to authenticated;

-- Mises à jour en direct
do $$
declare t text;
begin
  foreach t in array array['lists', 'list_items', 'list_claims', 'ledgers', 'expenses', 'polls', 'poll_votes'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- ---------- Rappels (notification pour soi à l'heure choisie) --------
create table if not exists public.reminders (
  id              bigint generated always as identity primary key,
  user_id         uuid not null default auth.uid() references public.profiles on delete cascade,
  conversation_id uuid references public.conversations on delete cascade,
  message         text not null check (char_length(message) between 1 and 200),
  remind_at       timestamptz not null,
  sent_at         timestamptz,
  created_at      timestamptz not null default now()
);
create index if not exists reminders_due_idx on public.reminders (remind_at) where sent_at is null;
-- identifiant créé par le téléphone : le rappel local (hors réseau) et le push du serveur ne font qu'une notification
alter table public.reminders add column if not exists client_id uuid unique;
alter table public.reminders enable row level security;
drop policy if exists "reminders own" on public.reminders;
create policy "reminders own" on public.reminders for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and (conversation_id is null or public.is_member(conversation_id)));
grant select, insert, update, delete on public.reminders to authenticated;

-- Chaque minute : s'il y a des rappels échus, la fonction "push" les envoie
create or replace function public.send_due_reminders()
returns void language plpgsql security definer set search_path = public as $$
declare secret text;
begin
  -- ménage : les rappels passés depuis plus de 24 h disparaissent
  delete from reminders where remind_at < now() - interval '24 hours';
  if not exists (select 1 from reminders where sent_at is null and remind_at <= now()) then return; end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is null then return; end if;
  perform net.http_post(
    url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
    body := jsonb_build_object('event', 'reminders')
  );
end $$;
revoke execute on function public.send_due_reminders() from public, anon, authenticated;

select cron.unschedule('send-reminders') where exists (select 1 from cron.job where jobname = 'send-reminders');
select cron.schedule('send-reminders', '* * * * *', 'select public.send_due_reminders()');


-- #####################################################################
-- tools2.sql
-- #####################################################################
-- LePtiGrp - comptes et sondages, suite :
--  * dépenses récurrentes (chaque semaine / mois / an, arrêtables)
--  * sondages modifiables (sauf réponses déjà votées), clôture maintenant ou programmée, dates réelles des sondages de dates
-- À lancer après tools.sql (relançable sans risque), puis security.sql.

-- ---------- Dépenses récurrentes ----------
alter table public.expenses add column if not exists repeat text check (repeat in ('week', 'month', 'year'));
alter table public.expenses add column if not exists repeat_until timestamptz;  -- arrêtée à cette date

-- ---------- Sondages ----------
alter table public.polls add column if not exists closes_at timestamptz;  -- clôture (passée = clôturé)
alter table public.polls add column if not exists dates date[];           -- sondage de dates : la date de chaque réponse

-- Plus de vote (ni de retrait de vote) après la clôture
create or replace function public.poll_closed_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() > 1 then return coalesce(new, old); end if;
  if exists (select 1 from polls where id = coalesce(new.poll_id, old.poll_id) and closes_at <= now()) then
    raise exception 'Ce sondage est clôturé';
  end if;
  return coalesce(new, old);
end $$;
revoke all on function public.poll_closed_guard() from public, anon, authenticated;
drop trigger if exists on_vote_closed on public.poll_votes;
create trigger on_vote_closed before insert or delete on public.poll_votes
  for each row execute function public.poll_closed_guard();

-- Modifier un sondage : opts = [{"from": ancien n° ou null, "text": "…"}, …] dans le nouvel ordre.
-- Une réponse déjà votée doit rester, avec le même texte ; les votes suivent leur réponse.
create or replace function public.edit_poll(p uuid, q text, opts jsonb, multi boolean, closes timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare pl polls; o jsonb; i int := 0; texts text[] := '{}'; ds date[] := '{}'; f int; kept int[] := '{}';
begin
  select * into pl from polls where id = p;
  if pl.id is null or not tool_access(pl.conversation_id, pl.participants) then raise exception 'Sondage introuvable'; end if;
  if not tool_right(pl.conversation_id, 'poll') then raise exception 'Tu n''as pas le droit de modifier ce sondage'; end if;
  if coalesce(trim(q), '') = '' or char_length(trim(q)) > 200 then raise exception 'Question invalide'; end if;
  for o in select * from jsonb_array_elements(opts) loop
    f := (o->>'from')::int;
    if f is not null then
      if f < 0 or f >= cardinality(pl.options) or f = any(kept) then raise exception 'Réponse inconnue'; end if;
      if exists (select 1 from poll_votes where poll_id = p and option = f) and trim(o->>'text') <> pl.options[f + 1] then
        raise exception 'La réponse « % » a déjà des votes : elle ne peut pas changer', pl.options[f + 1];
      end if;
      kept := kept || f;
    end if;
    if coalesce(trim(o->>'text'), '') = '' or char_length(trim(o->>'text')) > 80 then raise exception 'Réponse vide ou trop longue'; end if;
    texts := texts || trim(o->>'text');
    ds := ds || case when f is not null and pl.dates is not null then pl.dates[f + 1] else (o->>'date')::date end;
  end loop;
  if cardinality(texts) not between 2 and 31 then raise exception 'Entre 2 et 31 réponses'; end if;
  if exists (select 1 from poll_votes where poll_id = p and not (option = any(kept))) then
    raise exception 'Une réponse déjà votée ne peut pas être supprimée';
  end if;
  -- les votes suivent leur réponse (décalage temporaire pour éviter les doublons de clé)
  update poll_votes set option = option + 1000 where poll_id = p;
  i := 0;
  for o in select * from jsonb_array_elements(opts) loop
    f := (o->>'from')::int;
    if f is not null then update poll_votes set option = i where poll_id = p and option = f + 1000; end if;
    i := i + 1;
  end loop;
  update polls set question = trim(q), options = texts, multiple = coalesce(multi, multiple), closes_at = closes,
    dates = case when pl.dates is null then null else ds end
   where id = p;
end $$;
revoke all on function public.edit_poll(uuid, text, jsonb, boolean, timestamptz) from public, anon;
grant execute on function public.edit_poll(uuid, text, jsonb, boolean, timestamptz) to authenticated;

-- Clôturer maintenant (ou rouvrir avec null)
create or replace function public.close_poll(p uuid, at_ timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare pl polls;
begin
  select * into pl from polls where id = p;
  if pl.id is null or not tool_access(pl.conversation_id, pl.participants) then raise exception 'Sondage introuvable'; end if;
  if not tool_right(pl.conversation_id, 'poll') then raise exception 'Tu n''as pas le droit de clôturer ce sondage'; end if;
  update polls set closes_at = at_ where id = p;
end $$;
revoke all on function public.close_poll(uuid, timestamptz) from public, anon;
grant execute on function public.close_poll(uuid, timestamptz) to authenticated;


-- #####################################################################
-- media.sql
-- #####################################################################
-- Photos chiffrées de bout en bout (bucket privé « media »)
-- Le serveur ne stocke que des fichiers chiffrés : la clé de chaque photo est dans le message chiffré.

alter table public.messages add column if not exists has_media boolean not null default false;
create index if not exists messages_media_idx on public.messages (conversation_id, created_at desc) where has_media;

insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', false, 5242880)
on conflict (id) do update set public = false, file_size_limit = 5242880;

-- Chemin : <conversation_id>/<client_id>
create or replace function public.media_conv(name text) returns uuid
language sql immutable as $$
  select case when (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' then ((storage.foldername(name))[1])::uuid end
$$;

drop policy if exists "media read members" on storage.objects;
drop policy if exists "media insert members" on storage.objects;
drop policy if exists "media update own" on storage.objects;
drop policy if exists "media delete own" on storage.objects;
create policy "media read members" on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.is_member(public.media_conv(name)));
create policy "media insert members" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_member(public.media_conv(name)));
create policy "media update own" on storage.objects for update to authenticated
  using (bucket_id = 'media' and owner_id = auth.uid()::text and public.is_member(public.media_conv(name)));
create policy "media delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and owner_id = auth.uid()::text);

-- ---------- Garde-fou des clés de conversation (audit sécurité) -------------------
-- Une nouvelle epoch doit suivre la précédente (max + 1), être signée par une clé publiée de son auteur
-- et contenir la clé actuelle de chaque membre qui en a une : un membre ne peut plus casser le chiffrement des autres.
-- En cas de refus : code 23505, l'appli recharge les membres et réessaie.
create or replace function public.conv_epochs_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  last int;
  want int;
  ok int;
begin
  perform pg_advisory_xact_lock(hashtext(new.conversation_id::text));
  select coalesce(max(epoch), 0) into last from conv_epochs where conversation_id = new.conversation_id;
  if new.epoch <> last + 1 then
    raise exception 'epoch % attendue', last + 1 using errcode = '23505';
  end if;
  if not exists (select 1 from user_keys where user_id = new.created_by and sign_pk = new.signer_pk) then
    raise exception 'clé de signature inconnue' using errcode = '42501';
  end if;
  if jsonb_typeof(new.keys) <> 'object' then
    raise exception 'clés invalides' using errcode = '22023';
  end if;
  with cur as (
    select distinct on (k.user_id) k.user_id, k.box_pk
    from members m join user_keys k on k.user_id = m.user_id
    where m.conversation_id = new.conversation_id
    order by k.user_id, k.created_at desc
  )
  select count(*), count(*) filter (where new.keys -> (cur.user_id::text) ->> 'pk' = cur.box_pk) into want, ok from cur;
  if ok <> want or want <> (select count(*) from jsonb_object_keys(new.keys)) then
    raise exception 'clés incomplètes pour les membres actuels' using errcode = '23505';
  end if;
  return new;
end $$;
drop trigger if exists conv_epochs_guard on public.conv_epochs;
create trigger conv_epochs_guard before insert on public.conv_epochs for each row execute function public.conv_epochs_guard();


-- #####################################################################
-- event.sql
-- #####################################################################
-- LePtiGrp - date de groupe SUPPRIMÉE (choix de Jo, 28/12) : les dates passent par le Calendrier (calendar.sql).
-- Retire ce que l'ancienne version de ce fichier créait. Relançable.
drop function if exists public.set_group_event(uuid, date);
alter table public.conversations drop column if exists event_date;


-- #####################################################################
-- cleanup.sql
-- #####################################################################
-- LePtiGrp - suppression des conversations et de toutes leurs données
-- À lancer après extras.sql et push.sql (relançable). Relancer security.sql ensuite.
--
-- Groupe supprimé par le super admin : tout part (messages, outils rattachés, rappels, clés, photos).
-- Conversation à deux : « Supprimer » la masque pour soi ; quand les deux l'ont supprimée
-- (et rien n'a été écrit depuis), elle est supprimée pour de bon, avec tout ce qui va avec.
-- Les tables liées sont en « on delete cascade » ; les fichiers photo, eux, sont effacés
-- par la fonction push (seule à pouvoir supprimer des fichiers du stockage).

-- Demande à la fonction push d'effacer les photos d'une conversation (dossier media/<conv>/)
create or replace function public.purge_media(conv uuid)
returns void language plpgsql security definer set search_path = public as $$
declare secret text;
begin
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is null then return; end if;
  perform net.http_post(
    url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
    body := jsonb_build_object('event', 'purge', 'conv', conv)
  );
end $$;
revoke all on function public.purge_media(uuid) from public, anon, authenticated;

create or replace function public.delete_group(conv uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from conversations where id = conv and is_group) then raise exception 'Groupe introuvable'; end if;
  if public.my_role(conv) is distinct from 'super_admin' then raise exception 'Réservé au super admin'; end if;
  delete from conversations where id = conv;
  perform purge_media(conv);
end $$;
revoke all on function public.delete_group(uuid) from public, anon;
grant execute on function public.delete_group(uuid) to authenticated;

-- Conversation à deux masquée des deux côtés : suppression définitive
create or replace function public.purge_hidden_dm()
returns trigger language plpgsql security definer set search_path = public as $$
declare c conversations;
begin
  if new.hidden_at is null then return null; end if;
  select * into c from conversations where id = new.conversation_id;
  if c.id is null or c.is_group then return null; end if;
  if exists (select 1 from members m where m.conversation_id = c.id
             and (m.hidden_at is null or m.hidden_at < c.last_message_at)) then
    return null;
  end if;
  delete from conversations where id = c.id;
  perform purge_media(c.id);
  return null;
end $$;
drop trigger if exists on_dm_hidden on public.members;
create trigger on_dm_hidden after update of hidden_at on public.members
  for each row execute function public.purge_hidden_dm();

-- Conversation sans plus aucun membre (tout le monde est parti, comptes supprimés) : suppression totale
create or replace function public.purge_empty_conv()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from conversations where id = old.conversation_id)
     and not exists (select 1 from members where conversation_id = old.conversation_id) then
    delete from conversations where id = old.conversation_id;
    perform purge_media(old.conversation_id);
  end if;
  return null;
end $$;
revoke all on function public.purge_empty_conv() from public, anon, authenticated;
drop trigger if exists on_member_gone on public.members;
create trigger on_member_gone after delete on public.members
  for each row execute function public.purge_empty_conv();

-- Ménage des conversations déjà vides
do $$ declare c uuid; begin
  for c in select id from public.conversations x where not exists (select 1 from public.members m where m.conversation_id = x.id) loop
    delete from public.conversations where id = c;
    perform public.purge_media(c);
  end loop;
end $$;


-- #####################################################################
-- activity.sql
-- #####################################################################
-- LePtiGrp - activité des outils dans le chat + pense-bête lié à un compte
-- À lancer après tools.sql, e2ee.sql et push.sql (relançable sans risque).
--
-- Quand un pense-bête, un compte ou un sondage est rattaché à une conv, chaque modif
-- (élément ajouté / coché / supprimé, prise, dépense, vote) écrit un message « activité »
-- dans la conv. Les modifs d'une même personne sur le même outil sont regroupées dans
-- un seul message tant qu'elles se suivent (moins de 10 min, rien entre deux) : une seule notif.
-- Ces messages sont en clair, comme les outils eux-mêmes (pas encore chiffrés).

-- ---------- Pense-bête lié à un compte --------------------------------
alter table public.lists add column if not exists ledger_id uuid references public.ledgers on delete set null;

create or replace function public.check_list_ledger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.ledger_id is not null and new.ledger_id is distinct from old.ledger_id and not can_access_ledger(new.ledger_id) then
    raise exception 'Compte introuvable';
  end if;
  return new;
end $$;
drop trigger if exists on_list_ledger on public.lists;
create trigger on_list_ledger before insert or update of ledger_id on public.lists
  for each row execute function public.check_list_ledger();

-- ---------- Réglages : afficher / notifier l'activité ----------------
-- Par outil ('list' pense-bêtes, 'poll' sondages, 'ledger' comptes) : « Chat » (show_tools) et « Notif » (notify_tools).
-- Par conv (vide = réglage par défaut du profil). Par défaut : rien dans le chat, tout en notif.
drop function if exists public.my_conversations();
alter table public.members drop column if exists show_activity;
alter table public.profiles drop column if exists show_activity_default;
alter table public.members drop column if exists notify_activity;
alter table public.profiles drop column if exists notify_activity_default;
alter table public.members add column if not exists show_tools text[];
alter table public.members add column if not exists notify_tools text[];
alter table public.profiles add column if not exists show_tools_default text[] not null default '{}';
alter table public.profiles add column if not exists notify_tools_default text[] not null default '{list,poll,ledger}';
grant update (show_tools, notify_tools) on public.members to authenticated;
grant update (show_tools_default, notify_tools_default) on public.profiles to authenticated;

-- ---------- Messages d'activité ---------------------------------------
alter table public.messages add column if not exists kind text not null default 'msg';
alter table public.messages drop constraint if exists messages_kind_check;
alter table public.messages add constraint messages_kind_check check (kind in ('msg', 'activity', 'member'));  -- 'member' : members.sql
alter table public.messages add column if not exists tool text check (tool in ('list', 'ledger', 'poll'));
alter table public.messages add column if not exists tool_id uuid;
alter table public.messages add column if not exists tool_name text;
alter table public.messages add column if not exists tool_new boolean not null default false;  -- création d'outil, toujours affichée (tool-created.sql)

-- Chiffrement obligatoire, sauf cartes de sondage et messages d'activité écrits par le serveur
create or replace function public.messages_require_e2ee()
returns trigger language plpgsql as $$
begin
  if new.kind in ('activity', 'member') then  -- 'member' : arrivées / départs (members.sql)
    if coalesce(current_setting('leptigrp.activity', true), '') <> 'on' then
      raise exception 'Message d''activité réservé au serveur';
    end if;
    return new;
  end if;
  if new.ciphertext is null and new.poll_id is null then
    raise exception 'Les messages doivent être chiffrés : mets l''appli à jour';
  end if;
  return new;
end $$;

-- Ajoute une ligne d'activité (regroupée avec mon dernier message d'activité si possible)
create or replace function public.log_activity(conv uuid, kind_ text, tool_ uuid, name_ text, line text)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  last messages;
  lines text[];
begin
  if conv is null or me is null or line is null then return; end if;
  if not exists (select 1 from members where conversation_id = conv and user_id = me) then return; end if;
  select * into last from messages where conversation_id = conv order by created_at desc, id desc limit 1;
  if last.kind = 'activity' and last.author_id = me and last.tool_id = tool_ and last.created_at > now() - interval '10 minutes' then
    lines := string_to_array(last.content, E'\n');
    if lines[array_length(lines, 1)] = line then return; end if;
    lines := (lines || line)[greatest(1, array_length(lines, 1) - 10):];
    update messages set content = left(array_to_string(lines, E'\n'), 4000), tool_name = name_,
           created_at = case when tool_new then created_at else now() end  -- la carte de création ne bouge pas
     where id = last.id;
  else
    perform set_config('leptigrp.activity', 'on', true);
    insert into messages (conversation_id, author_id, content, kind, tool, tool_id, tool_name, mentions, mention_all)
    values (conv, me, line, 'activity', kind_, tool_, name_, '{}', false);
    perform set_config('leptigrp.activity', '', true);
  end if;
end $$;
revoke all on function public.log_activity(uuid, text, uuid, text, text) from public, anon, authenticated;

create or replace function public.fmt_eur(x numeric)
returns text language sql immutable as $$ select replace(to_char(x, 'FM999999990.00'), '.', ',') || ' €' $$;

-- Pense-bête : éléments ajoutés, cochés, supprimés
create or replace function public.activity_list_item()
returns trigger language plpgsql security definer set search_path = public as $$
declare l lists; r list_items := coalesce(new, old); line text;
begin
  select * into l from lists where id = r.list_id;
  if l.conversation_id is null then return null; end if;
  line := case
    when tg_op = 'INSERT' then '+ ' || r.content || coalesce(' (' || nullif(r.quantity, '') || ')', '')
    when tg_op = 'DELETE' then '− ' || r.content
    when new.checked and not old.checked then '✓ ' || r.content
    when old.checked and not new.checked then '↺ ' || r.content
    when new.content <> old.content then '✎ ' || old.content || ' → ' || new.content
  end;
  perform log_activity(l.conversation_id, 'list', l.id, l.name, line);
  return null;
end $$;
drop trigger if exists on_list_item_activity on public.list_items;
create trigger on_list_item_activity after insert or delete or update of checked, content on public.list_items
  for each row execute function public.activity_list_item();

-- Pense-bête : « je prends »
create or replace function public.activity_claim()
returns trigger language plpgsql security definer set search_path = public as $$
declare l lists; i list_items; r list_claims := coalesce(new, old);
begin
  select * into i from list_items where id = r.item_id;
  if i.id is null then return null; end if;  -- élément supprimé (cascade)
  select * into l from lists where id = i.list_id;
  if l.conversation_id is null then return null; end if;
  perform log_activity(l.conversation_id, 'list', l.id, l.name, case
    when tg_op = 'DELETE' then 'ne prend plus ' || i.content
    else 'prend ' || i.content || coalesce(' (' || trim_scale(r.qty)::text || ')', '') end);
  return null;
end $$;
drop trigger if exists on_claim_activity on public.list_claims;
create trigger on_claim_activity after insert or delete on public.list_claims
  for each row execute function public.activity_claim();

-- Comptes : dépenses
create or replace function public.activity_expense()
returns trigger language plpgsql security definer set search_path = public as $$
declare g ledgers; r expenses := coalesce(new, old);
begin
  select * into g from ledgers where id = r.ledger_id;
  if g.conversation_id is null then return null; end if;
  perform log_activity(g.conversation_id, 'ledger', g.id, g.name, case tg_op
    when 'INSERT' then '💶 ' || r.label || ' : ' || fmt_eur(r.amount)
    when 'DELETE' then '− ' || r.label || ' (' || fmt_eur(r.amount) || ')'
    else '✎ ' || new.label || ' : ' || fmt_eur(new.amount) end);
  return null;
end $$;
drop trigger if exists on_expense_activity on public.expenses;
create trigger on_expense_activity after insert or delete or update of label, amount, paid_by, split on public.expenses
  for each row execute function public.activity_expense();

-- Sondages : votes
create or replace function public.activity_vote()
returns trigger language plpgsql security definer set search_path = public as $$
declare p polls;
begin
  select * into p from polls where id = new.poll_id;
  if p.conversation_id is null then return null; end if;
  perform log_activity(p.conversation_id, 'poll', p.id, p.question, 'a voté « ' || coalesce(p.options[new.option + 1], '?') || ' »');
  return null;
end $$;
drop trigger if exists on_vote_activity on public.poll_votes;
create trigger on_vote_activity after insert on public.poll_votes
  for each row execute function public.activity_vote();

-- ---------- Liste des convs : l'activité masquée ne compte pas -------
create function public.my_conversations()
returns table (
  id uuid, is_group boolean, name text, avatar_url text, other_user_id uuid,
  is_favorite boolean, notify_all boolean, notify_mentions boolean, notify_pins boolean,
  last_message_at timestamptz, last_content text, last_author text, unread int,
  last_ciphertext text, last_epoch int, last_author_id uuid, last_client_id uuid,
  show_tools text[], notify_tools text[], last_kind text)
language sql stable security definer set search_path = public as $$
  select c.id, c.is_group,
         case when c.is_group then c.name else op.display_name end,
         case when c.is_group then c.avatar_url else op.avatar_url end,
         op.id,
         m.is_favorite, m.notify_all, m.notify_mentions, m.notify_pins,
         c.last_message_at, lm.content, la.display_name,
         (select count(*)::int from messages x where x.conversation_id = c.id
             and x.created_at > m.last_read_at and x.author_id <> auth.uid()
             and (x.kind = 'msg' or x.tool = any(sa.v) or x.tool_new)),
         lm.ciphertext, lm.epoch, lm.author_id, lm.client_id,
         m.show_tools, m.notify_tools, lm.kind
    from members m
    join conversations c on c.id = m.conversation_id
    join profiles me on me.id = m.user_id
    cross join lateral (select coalesce(m.show_tools, me.show_tools_default) as v) sa
    left join lateral (
      select p.* from members o join profiles p on p.id = o.user_id
       where not c.is_group and o.conversation_id = c.id and o.user_id <> auth.uid() limit 1) op on true
    left join lateral (
      select * from messages x where x.conversation_id = c.id
         and (m.hidden_at is null or x.created_at > m.hidden_at)
         and (x.kind in ('msg', 'member') or x.tool = any(sa.v) or x.tool_new)
       order by x.created_at desc limit 1) lm on true
    left join profiles la on la.id = lm.author_id
   where m.user_id = auth.uid()
     and (m.hidden_at is null or c.last_message_at > m.hidden_at)
   order by m.is_favorite desc, c.last_message_at desc;
$$;
grant execute on function public.my_conversations() to authenticated;


-- #####################################################################
-- calendar.sql
-- #####################################################################
-- LePtiGrp - Calendrier (4e outil du menu ▽) : événements à une date, partagés comme les autres outils
-- (moi seul / une conv / avec des amis), chacun répond « je viens » ou « je ne viens pas ».
-- À lancer après tools.sql, activity.sql et push.sql (relançable sans risque), puis security.sql.

create table if not exists public.events (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references public.profiles on delete cascade,
  conversation_id uuid references public.conversations on delete cascade,
  participants    uuid[] not null default array[auth.uid()],
  title           text not null check (char_length(title) between 1 and 100),
  day             date not null,
  at_time         time,                                   -- heure (facultative)
  place           text check (char_length(place) <= 100), -- lieu (facultatif)
  created_at      timestamptz not null default now()
);
-- Récurrence : chaque jour / semaine / mois / année, jusqu'à une date (facultative)
alter table public.events add column if not exists repeat text check (repeat in ('day', 'week', 'month', 'year'));
alter table public.events add column if not exists repeat_until date;
-- Événement sur plusieurs jours : dernier jour (null = un seul jour)
alter table public.events add column if not exists end_day date;
alter table public.events drop constraint if exists events_end_day_check;
alter table public.events add constraint events_end_day_check check (end_day is null or end_day > day);
create index if not exists events_conv_idx on public.events (conversation_id);
create index if not exists events_day_idx on public.events (day);

create table if not exists public.event_replies (
  event_id uuid not null references public.events on delete cascade,
  user_id  uuid not null default auth.uid() references public.profiles on delete cascade,
  going    boolean not null,
  at       timestamptz not null default now(),
  primary key (event_id, user_id)
);

-- ---------- Accès (RLS), comme les autres outils ----------------------
create or replace function public.can_access_event(e uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select tool_access(conversation_id, participants) from events where id = e), false)
$$;

alter table public.events enable row level security;
drop policy if exists "events read" on public.events;
create policy "events read" on public.events for select to authenticated using (public.tool_access(conversation_id, participants));
drop policy if exists "events create" on public.events;
create policy "events create" on public.events for insert to authenticated with check (public.tool_create_ok(owner_id, conversation_id, participants));
drop policy if exists "events edit" on public.events;
create policy "events edit" on public.events for update to authenticated using (public.tool_access(conversation_id, participants)) with check (public.tool_access(conversation_id, participants));
drop policy if exists "events delete" on public.events;
create policy "events delete" on public.events for delete to authenticated using (public.tool_access(conversation_id, participants));
grant select, insert, delete on public.events to authenticated;
revoke update on public.events from authenticated;
grant update (title, day, end_day, at_time, place, repeat, repeat_until) on public.events to authenticated;

alter table public.event_replies enable row level security;
drop policy if exists "replies read" on public.event_replies;
create policy "replies read" on public.event_replies for select to authenticated using (public.can_access_event(event_id));
drop policy if exists "replies mine" on public.event_replies;
create policy "replies mine" on public.event_replies for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.can_access_event(event_id));
grant select, insert, update, delete on public.event_replies to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table public.events; exception when others then null; end;
  begin alter publication supabase_realtime add table public.event_replies; exception when others then null; end;
end $$;

-- ---------- Activité dans le chat (outil 'event') ---------------------
alter table public.messages drop constraint if exists messages_tool_check;
alter table public.messages add constraint messages_tool_check check (tool in ('list', 'ledger', 'poll', 'event', 'santa'));  -- 'santa' : santa.sql

-- Les notifs d'activité du calendrier sont activées par défaut (une seule fois : ne réactive pas un choix de l'utilisateur)
do $$ begin
  if pg_get_expr((select adbin from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
                   where d.adrelid = 'public.profiles'::regclass and a.attname = 'notify_tools_default'), 'public.profiles'::regclass) not like '%event%' then
    alter table public.profiles alter column notify_tools_default set default '{list,poll,ledger,event}';
    update public.profiles set notify_tools_default = notify_tools_default || '{event}' where not ('event' = any(notify_tools_default));
    update public.members set notify_tools = notify_tools || '{event}' where notify_tools is not null and not ('event' = any(notify_tools));
  end if;
end $$;

create or replace function public.fmt_day(d date, t time)
returns text language sql immutable as $$
  select (array['dim.','lun.','mar.','mer.','jeu.','ven.','sam.'])[extract(dow from d)::int + 1] || ' ' || to_char(d, 'FMDD/MM')
         || coalesce(' à ' || replace(to_char(t, 'FMHH24"h"MI'), 'h00', 'h'), '')
$$;

-- « sam. 05/12 à 20h → lun. 07/12 » (plusieurs jours)
create or replace function public.fmt_days(d date, t time, e date)
returns text language sql immutable as $$
  select public.fmt_day(d, t) || coalesce(' → ' || public.fmt_day(e, null), '')
$$;

create or replace function public.fmt_repeat(r text, u date)
returns text language sql immutable as $$
  select case r when 'day' then ' · 🔁 chaque jour' when 'week' then ' · 🔁 chaque semaine'
                when 'month' then ' · 🔁 chaque mois' when 'year' then ' · 🔁 chaque année' else '' end
         || case when r is not null and u is not null then ' jusqu''au ' || to_char(u, 'FMDD/MM/YYYY') else '' end
$$;

create or replace function public.activity_event()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.conversation_id is null then return null; end if;
  if tg_op = 'INSERT' then
    perform log_activity(new.conversation_id, 'event', new.id, new.title, '📅 ' || fmt_days(new.day, new.at_time, new.end_day) || coalesce(' · ' || nullif(new.place, ''), '') || fmt_repeat(new.repeat, new.repeat_until));
  elsif (new.day, new.end_day, new.at_time, new.title, new.place, new.repeat, new.repeat_until) is distinct from (old.day, old.end_day, old.at_time, old.title, old.place, old.repeat, old.repeat_until) then
    perform log_activity(new.conversation_id, 'event', new.id, new.title, '✎ ' || fmt_days(new.day, new.at_time, new.end_day) || coalesce(' · ' || nullif(new.place, ''), '') || fmt_repeat(new.repeat, new.repeat_until));
  end if;
  return null;
end $$;
drop trigger if exists on_event_activity on public.events;
create trigger on_event_activity after insert or update of title, day, end_day, at_time, place, repeat, repeat_until on public.events
  for each row execute function public.activity_event();

create or replace function public.activity_event_reply()
returns trigger language plpgsql security definer set search_path = public as $$
declare e events;
begin
  select * into e from events where id = coalesce(new.event_id, old.event_id);
  if e.conversation_id is null then return null; end if;
  if tg_op = 'UPDATE' and new.going = old.going then return null; end if;
  perform log_activity(e.conversation_id, 'event', e.id, e.title, case
    when tg_op = 'DELETE' then 'n''a plus répondu'
    when new.going then '✓ vient'
    else '✗ ne vient pas' end);
  return null;
end $$;
drop trigger if exists on_event_reply_activity on public.event_replies;
create trigger on_event_reply_activity after insert or update or delete on public.event_replies
  for each row execute function public.activity_event_reply();

-- ---------- Invitation « avec des amis » : carte + notif dans le chat avec chacun (tool-dm.sql) ----------
drop trigger if exists on_event_invite on public.events;
drop function if exists public.notify_event_invite();

revoke all on function public.activity_event(), public.activity_event_reply() from public, anon, authenticated;


-- #####################################################################
-- event_files.sql
-- #####################################################################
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


-- #####################################################################
-- reactions.sql
-- #####################################################################
-- Réactions aux messages (un smiley par personne et par message, comme WhatsApp)
-- En clair : seul l'emoji est stocké, pas le contenu du message.
create table if not exists public.message_reactions (
  message_id bigint not null references public.messages(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index if not exists message_reactions_msg on public.message_reactions(message_id);

alter table public.message_reactions enable row level security;

drop policy if exists "reactions_select" on public.message_reactions;
create policy "reactions_select" on public.message_reactions for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id and public.is_member(m.conversation_id)));

drop policy if exists "reactions_write" on public.message_reactions;
create policy "reactions_write" on public.message_reactions for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and exists (select 1 from public.messages m where m.id = message_id and public.is_member(m.conversation_id)));

revoke all on public.message_reactions from anon;
grant select, insert, update, delete on public.message_reactions to authenticated;
grant all on public.message_reactions to service_role;

do $$ begin
  begin alter publication supabase_realtime add table public.message_reactions; exception when others then null; end;
end $$;


-- #####################################################################
-- activity-merge.sql
-- #####################################################################
-- LePtiGrp - activité des outils : seul l'état final s'affiche dans le chat
-- À lancer APRÈS activity.sql et calendar.sql (relançable sans risque ; à relancer si l'un des deux est relancé).
--
-- Avant : cocher / décocher / recocher un élément, ou répondre « vient » puis « ne vient pas » puis « vient »,
-- ajoutait une ligne par clic au message d'activité. Maintenant chaque ligne a une clé (élément coché,
-- réponse à l'événement, prise…) : un nouveau clic sur la même chose REMPLACE l'ancienne ligne, et un
-- aller-retour (retour à l'état d'avant) l'EFFACE. Un message d'activité vidé est supprimé (pas de notif :
-- la fonction push attend quelques secondes avant de lire un message d'activité).

-- [clé, état de départ] pour chaque ligne du message (même ordre que les lignes ; null = ligne sans clé)
alter table public.messages add column if not exists activity_keys jsonb;

-- Comme log_activity, avec une clé « aspect:objet » (ex. 'chk:42') et l'état avant / après le clic
create or replace function public.log_activity_kv(conv uuid, kind_ text, tool_ uuid, name_ text, line text,
                                                  key_ text, from_ text, to_ text)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  last messages;
  lines text[];
  keys jsonb;
  k jsonb;
  obj text := split_part(key_, ':', 2);
  start text;          -- état avant le 1er clic de ce regroupement
  out_l text[] := '{}';
  out_k jsonb := '[]';
  n int;
begin
  if conv is null or me is null or line is null or key_ is null then return; end if;
  if not exists (select 1 from members where conversation_id = conv and user_id = me) then return; end if;
  select * into last from messages where conversation_id = conv order by created_at desc, id desc limit 1;

  if not coalesce(last.kind = 'activity' and last.author_id = me and last.tool_id = tool_
                  and last.created_at > now() - interval '10 minutes', false) then
    if from_ is not distinct from to_ then return; end if;
    perform set_config('leptigrp.activity', 'on', true);
    insert into messages (conversation_id, author_id, content, kind, tool, tool_id, tool_name, mentions, mention_all, activity_keys)
    values (conv, me, line, 'activity', kind_, tool_, name_, '{}', false, jsonb_build_array(jsonb_build_array(key_, from_)));
    perform set_config('leptigrp.activity', '', true);
    return;
  end if;

  -- Regroupement : on retire l'ancienne ligne de cette clé (en gardant son état de départ)
  lines := string_to_array(last.content, E'\n');
  keys := coalesce(last.activity_keys, '[]'::jsonb);
  for i in 1 .. coalesce(array_length(lines, 1), 0) loop
    k := keys -> (i - 1);
    if jsonb_typeof(k) = 'array' then
      if k ->> 0 = key_ then start := k ->> 1; continue; end if;
      -- élément supprimé : ses coches / modifs / prises n'ont plus d'intérêt
      if key_ like 'item:%' and to_ = 'absent' and split_part(k ->> 0, ':', 2) = obj then continue; end if;
    end if;
    out_l := out_l || lines[i];
    out_k := out_k || jsonb_build_array(coalesce(k, 'null'::jsonb));
  end loop;
  start := coalesce(start, from_);

  if start is distinct from to_ then
    if key_ like 'edit:%' then line := '✎ ' || start || ' → ' || to_; end if;  -- texte d'origine → texte final
    out_l := out_l || line;
    out_k := out_k || jsonb_build_array(jsonb_build_array(key_, start));
  end if;

  n := coalesce(array_length(out_l, 1), 0);
  if n = 0 then  -- tout s'est annulé : le message disparaît
    delete from messages where id = last.id;
    return;
  end if;
  if out_l = lines then return; end if;
  if n > 11 then  -- on garde les 11 dernières lignes
    out_l := out_l[n - 10:];
    out_k := (select jsonb_agg(e order by o) from jsonb_array_elements(out_k) with ordinality t(e, o) where o > n - 11);
  end if;
  update messages set content = left(array_to_string(out_l, E'\n'), 4000), activity_keys = out_k,
                      tool_name = name_,
                      created_at = case when tool_new then created_at else now() end  -- la carte de création ne bouge pas
   where id = last.id;
end $$;
revoke all on function public.log_activity_kv(uuid, text, uuid, text, text, text, text, text) from public, anon, authenticated;

-- Pense-bête : éléments ajoutés, cochés, modifiés, supprimés
create or replace function public.activity_list_item()
returns trigger language plpgsql security definer set search_path = public as $$
declare l lists; r list_items := coalesce(new, old);
begin
  select * into l from lists where id = r.list_id;
  if l.conversation_id is null then return null; end if;
  if tg_op = 'INSERT' then
    perform log_activity_kv(l.conversation_id, 'list', l.id, l.name,
      '+ ' || r.content || coalesce(' (' || nullif(r.quantity, '') || ')', ''), 'item:' || r.id, 'absent', 'present');
  elsif tg_op = 'DELETE' then
    perform log_activity_kv(l.conversation_id, 'list', l.id, l.name, '− ' || r.content, 'item:' || r.id, 'present', 'absent');
  else
    if new.checked is distinct from old.checked then
      perform log_activity_kv(l.conversation_id, 'list', l.id, l.name,
        case when new.checked then '✓ ' else '↺ ' end || new.content, 'chk:' || r.id, old.checked::text, new.checked::text);
    end if;
    if new.content <> old.content then
      perform log_activity_kv(l.conversation_id, 'list', l.id, l.name,
        '✎ ' || old.content || ' → ' || new.content, 'edit:' || r.id, old.content, new.content);
    end if;
  end if;
  return null;
end $$;

-- Pense-bête : « je prends »
create or replace function public.activity_claim()
returns trigger language plpgsql security definer set search_path = public as $$
declare l lists; i list_items; r list_claims := coalesce(new, old);
begin
  select * into i from list_items where id = r.item_id;
  if i.id is null then return null; end if;  -- élément supprimé (cascade)
  select * into l from lists where id = i.list_id;
  if l.conversation_id is null then return null; end if;
  perform log_activity_kv(l.conversation_id, 'list', l.id, l.name,
    case when tg_op = 'DELETE' then 'ne prend plus ' || i.content
         else 'prend ' || i.content || coalesce(' (' || trim_scale(r.qty)::text || ')', '') end,
    'claim:' || i.id,
    case when tg_op = 'DELETE' then coalesce(trim_scale(r.qty)::text, 'oui') else 'non' end,
    case when tg_op = 'DELETE' then 'non' else coalesce(trim_scale(r.qty)::text, 'oui') end);
  return null;
end $$;

-- Calendrier : « vient » / « ne vient pas »
create or replace function public.activity_event_reply()
returns trigger language plpgsql security definer set search_path = public as $$
declare e events;
begin
  select * into e from events where id = coalesce(new.event_id, old.event_id);
  if e.conversation_id is null then return null; end if;
  if tg_op = 'UPDATE' and new.going = old.going then return null; end if;
  perform log_activity_kv(e.conversation_id, 'event', e.id, e.title,
    case when tg_op = 'DELETE' then 'n''a plus répondu' when new.going then '✓ vient' else '✗ ne vient pas' end,
    'reply:' || e.id,
    case when tg_op = 'INSERT' then 'aucune' else old.going::text end,
    case when tg_op = 'DELETE' then 'aucune' else new.going::text end);
  return null;
end $$;


-- #####################################################################
-- tool_rights.sql
-- #####################################################################
-- LePtiGrp - droits sur les outils d'un groupe (pense-bêtes, comptes, sondages, calendrier)
-- Réglables dans les paramètres du groupe : Tous / Admins / Super (par défaut : Tous).
-- « Gérer » = créer, renommer, supprimer l'outil et modifier son contenu (éléments d'un pense-bête,
-- dépenses, événement). Restent ouverts à tous les membres : cocher / prendre, voter, répondre à un événement.
-- À lancer après tools.sql et calendar.sql (relançable sans risque), puis security.sql.

create or replace function public.tool_right(conv uuid, kind text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare c conversations; r text; lvl text;
begin
  if conv is null then return true; end if;                 -- outil perso ou « avec des amis »
  select * into c from conversations where id = conv;
  if c.id is null or not c.is_group then return true; end if;  -- conv à deux : pas de droits
  r := my_role(conv);
  if r is null then return false; end if;
  if r = 'super_admin' then return true; end if;
  lvl := coalesce(c.permissions->>('tool_' || kind), 'all');
  return lvl = 'all' or (lvl = 'admins' and r = 'admin');
end $$;
revoke all on function public.tool_right(uuid, text) from public, anon;
grant execute on function public.tool_right(uuid, text) to authenticated;

-- Contrôle à chaque modif faite par un membre (pas lors des suppressions en cascade : pg_trigger_depth() > 1)
create or replace function public.guard_tool()
returns trigger language plpgsql security definer set search_path = public as $$
declare r jsonb := to_jsonb(coalesce(new, old)); conv uuid; kind text := tg_argv[0];
begin
  if pg_trigger_depth() > 1 or auth.uid() is null then return coalesce(new, old); end if;
  -- suppression de compte (account.sql) : les outils changent de propriétaire, quels que soient les droits du groupe
  if coalesce(current_setting('leptigrp.account', true), '') = 'on' then return coalesce(new, old); end if;
  -- un élément ou une dépense ne change jamais d'outil (l'appli ne le fait pas)
  if tg_op = 'UPDATE' and ((r->'list_id') is distinct from (to_jsonb(old)->'list_id') or (r->'ledger_id') is distinct from (to_jsonb(old)->'ledger_id')) then
    if tg_table_name in ('list_items', 'expenses') then raise exception 'Modification interdite'; end if;
  end if;
  if tg_table_name = 'list_items' then conv := (select conversation_id from lists where id = (r->>'list_id')::uuid);
  elsif tg_table_name = 'expenses' then conv := (select conversation_id from ledgers where id = (r->>'ledger_id')::uuid);
  else conv := (r->>'conversation_id')::uuid; end if;
  -- pense-bête : cocher, le niveau « restant » et l'ordre restent libres
  if tg_table_name = 'list_items' and tg_op = 'UPDATE' then
    if (to_jsonb(new) - array['checked', 'checked_by', 'level', 'position']) = (to_jsonb(old) - array['checked', 'checked_by', 'level', 'position']) then
      return new;
    end if;
  end if;
  if not tool_right(conv, kind) then
    raise exception 'Seuls les % de ce groupe peuvent modifier ça',
      case (select coalesce(permissions->>('tool_' || kind), 'all') from conversations where id = conv) when 'super' then 'super admins' else 'admins' end;
  end if;
  return coalesce(new, old);
end $$;
revoke all on function public.guard_tool() from public, anon, authenticated;

do $$
declare t text[];
begin
  foreach t slice 1 in array array[['lists', 'list'], ['list_items', 'list'], ['ledgers', 'ledger'], ['expenses', 'ledger'],
                                   ['polls', 'poll'], ['events', 'event'], ['santas', 'santa']] loop
    if to_regclass('public.' || t[1]) is not null then
      execute format('drop trigger if exists guard_tool on public.%I', t[1]);
      execute format('create trigger guard_tool before insert or update or delete on public.%I for each row execute function public.guard_tool(%L)', t[1], t[2]);
    end if;
  end loop;
end $$;


-- #####################################################################
-- beers.sql
-- #####################################################################
-- LePtiGrp - compteur de bières dues au dev (clics sur « Payer un café au dev »)
-- À lancer après extras.sql (relançable sans risque), puis relancer security.sql.

create table if not exists public.beers (
  user_id uuid primary key references public.profiles on delete cascade,
  count int not null default 0,
  last_at timestamptz not null default now()
);
alter table public.beers enable row level security;
revoke all on public.beers from anon, authenticated;

-- Un clic = une bière de plus ; renvoie mon total
create or replace function public.owe_beer()
returns int language sql security definer set search_path = public as $$
  insert into beers (user_id, count) values (auth.uid(), 1)
  on conflict (user_id) do update set count = beers.count + 1, last_at = now()
  returning count;
$$;
revoke all on function public.owe_beer() from public, anon;
grant execute on function public.owe_beer() to authenticated;

-- Admin : qui me doit combien
create or replace function public.beer_board()
returns table (user_id uuid, display_name text, count int, last_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_app_admin() then raise exception 'Réservé aux admins'; end if;
  return query select b.user_id, p.display_name, b.count, b.last_at
    from beers b join profiles p on p.id = b.user_id order by b.count desc, b.last_at desc;
end $$;
revoke all on function public.beer_board() from public, anon;
grant execute on function public.beer_board() to authenticated;

-- Admin : une bière payée = une de moins (la ligne disparaît à 0) ; renvoie le nouveau total
create or replace function public.beer_paid(who uuid)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_app_admin() then raise exception 'Réservé aux admins'; end if;
  update beers set count = count - 1 where user_id = who returning count into n;
  if n is not null and n <= 0 then delete from beers where user_id = who; n := 0; end if;
  return coalesce(n, 0);
end $$;
revoke all on function public.beer_paid(uuid) from public, anon;
grant execute on function public.beer_paid(uuid) to authenticated;


-- #####################################################################
-- stats.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - statistiques pour l'espace admin (compteurs seulement, jamais de contenu).
-- Relançable sans risque. Prérequis : extras.sql (is_app_admin). Les outils non installés comptent 0.
-- =====================================================================

-- Nombre de lignes d'une table (0 si elle n'existe pas), avec un filtre facultatif
create or replace function public.stat_count(tbl text, cond text default 'true')
returns bigint language plpgsql stable security definer set search_path = public as $$
declare n bigint;
begin
  if not public.is_app_admin() then raise exception 'Réservé à l''admin'; end if;
  if to_regclass('public.' || tbl) is null then return 0; end if;
  execute format('select count(*) from public.%I where %s', tbl, cond) into n;
  return n;
end $$;
revoke all on function public.stat_count(text, text) from public, anon, authenticated;

create or replace function public.app_stats()
returns jsonb language plpgsql stable security definer set search_path = public, auth as $$
declare r jsonb;
begin
  if not public.is_app_admin() then raise exception 'Réservé à l''admin'; end if;
  select jsonb_build_object(
    -- Comptes
    'users',          (select count(*) from profiles where deleted_at is null),
    'users_deleted',  (select count(*) from profiles where deleted_at is not null),
    'users_new_7d',   (select count(*) from profiles where deleted_at is null and created_at > now() - interval '7 days'),
    'active_1d',      (select count(*) from auth.users where last_sign_in_at > now() - interval '1 day'),
    'writers_7d',     (select count(distinct author_id) from messages where created_at > now() - interval '7 days' and kind is distinct from 'activity'),
    'writers_30d',    (select count(distinct author_id) from messages where created_at > now() - interval '30 days' and kind is distinct from 'activity'),
    'push_users',     (select count(distinct user_id) from push_subscriptions),
    'friendships',    (select count(*) / 2 from friendships),
    'circles',        public.stat_count('friend_circles'),
    -- Discussions
    'groups',         (select count(*) from conversations where is_group),
    'dms',            (select count(*) from conversations where not is_group),
    'avg_group_size', (select round(avg(n), 1) from (select count(*) n from members m join conversations c on c.id = m.conversation_id where c.is_group group by m.conversation_id) s),
    'biggest_group',  (select max(n) from (select count(*) n from members m join conversations c on c.id = m.conversation_id where c.is_group group by m.conversation_id) s),
    -- Messages
    'messages',       (select count(*) from messages where kind is distinct from 'activity'),
    'messages_24h',   (select count(*) from messages where kind is distinct from 'activity' and created_at > now() - interval '1 day'),
    'messages_7d',    (select count(*) from messages where kind is distinct from 'activity' and created_at > now() - interval '7 days'),
    'photos',         (select count(*) from messages where has_media),
    'pinned',         (select count(*) from messages where pinned_at is not null and (pinned_until is null or pinned_until > now())),
    'activity',       (select count(*) from messages where kind = 'activity'),
    'reactions',      public.stat_count('message_reactions'),
    -- 14 derniers jours : messages par jour (du plus ancien au plus récent)
    'per_day',        (select jsonb_agg(coalesce(c, 0) order by d) from generate_series(current_date - 13, current_date, interval '1 day') d
                         left join (select created_at::date dd, count(*) c from messages where kind is distinct from 'activity' and created_at > current_date - 14 group by 1) x on x.dd = d::date),
    -- Outils
    'lists',          public.stat_count('lists'),
    'list_items',     public.stat_count('list_items'),
    'ledgers',        public.stat_count('ledgers'),
    'expenses',       public.stat_count('expenses'),
    'polls',          public.stat_count('polls'),
    'votes',          public.stat_count('poll_votes'),
    'events',         public.stat_count('events'),
    'events_coming',  public.stat_count('events', 'day >= current_date'),
    'reminders',      public.stat_count('reminders', 'sent_at is null'),
    'feedback',       public.stat_count('feedback')
  ) into r;
  return r;
end $$;
revoke all on function public.app_stats() from public, anon;
grant execute on function public.app_stats() to authenticated;


-- #####################################################################
-- usage.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - remplissage de la base et du stockage (vu par l'admin) + alerte push tous les 10 %.
-- Au-delà de 90 % (12/12, demande de Jo) : base pleine = plus de nouveaux messages, stockage plein = plus de
-- photos / vidéos / fichiers. Le reste de l'appli marche (lecture, outils), on peut supprimer pour libérer de la place.
-- Relançable sans risque. Prérequis : extras.sql (app_admins), push.sql (Vault push_secret), pg_cron.
-- =====================================================================

-- Limites du plan (plan gratuit Supabase : base 500 Mo, stockage 1 Go). À modifier ici si le plan change.
create or replace function public.usage_limits(out db_limit bigint, out storage_limit bigint)
language sql immutable as $$ select 500::bigint * 1024 * 1024, 1024::bigint * 1024 * 1024 $$;

-- Taille actuelle : base (pg_database_size) et fichiers (somme des tailles dans storage.objects)
create or replace function public.usage_now(out db_bytes bigint, out storage_bytes bigint)
language sql stable security definer set search_path = public as $$
  select pg_database_size(current_database()),
         coalesce((select sum((metadata->>'size')::bigint) from storage.objects), 0)
$$;
revoke all on function public.usage_now() from public, anon, authenticated;

-- Pour la page Paramètres : réservé aux admins
create or replace function public.app_usage()
returns table (db_bytes bigint, db_limit bigint, storage_bytes bigint, storage_limit bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_app_admin() then raise exception 'Réservé à l''admin'; end if;
  return query select u.db_bytes, l.db_limit, u.storage_bytes, l.storage_limit from usage_now() u, usage_limits() l;
end $$;
revoke all on function public.app_usage() from public, anon;
grant execute on function public.app_usage() to authenticated;

-- Dernier palier notifié (0, 10, 20…) pour la base et le stockage
create table if not exists public.usage_alerts (
  kind      text primary key check (kind in ('db', 'storage')),
  last_step int not null default 0
);
-- dernier pourcentage mesuré (toutes les 10 min) : lu par les blocages ci-dessous sans tout recompter à chaque envoi
alter table public.usage_alerts add column if not exists pct numeric not null default 0;
alter table public.usage_alerts enable row level security;  -- aucune policy : invisible depuis l'appli

-- Toutes les heures : palier de 10 % franchi vers le haut → push à l'admin ; s'il redescend, on le mémorise aussi
create or replace function public.check_usage()
returns void language plpgsql security definer set search_path = public as $$
declare
  u record; l record; secret text; k text; p numeric; step int; last int;
begin
  select * into u from usage_now();
  select * into l from usage_limits();
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  foreach k in array array['db', 'storage'] loop
    p := 100.0 * (case k when 'db' then u.db_bytes else u.storage_bytes end) / (case k when 'db' then l.db_limit else l.storage_limit end);
    step := least(floor(p / 10) * 10, 100);
    insert into usage_alerts (kind) values (k) on conflict do nothing;
    select last_step into last from usage_alerts where kind = k;
    if step > last and secret is not null then
      perform net.http_post(
        url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
        body := jsonb_build_object('event', 'usage', 'kind', k, 'pct', round(p))
      );
    end if;
    update usage_alerts set last_step = step, pct = round(p, 1) where kind = k;
  end loop;
end $$;
revoke execute on function public.check_usage() from public, anon, authenticated;

select cron.unschedule('check-usage') where exists (select 1 from cron.job where jobname = 'check-usage');
select cron.schedule('check-usage', '*/10 * * * *', 'select public.check_usage()');

-- ---------- Blocage au-delà de 90 % ----------------------------------
create or replace function public.usage_full(what text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select pct >= 90 from usage_alerts where kind = what), false)
$$;
revoke all on function public.usage_full(text) from public, anon;
grant execute on function public.usage_full(text) to authenticated;

-- Pour l'appli : seulement « plein ou pas » (les tailles restent réservées à l'admin)
create or replace function public.usage_status(out db_full boolean, out storage_full boolean)
language sql stable security definer set search_path = public as $$
  select public.usage_full('db'), public.usage_full('storage')
$$;
revoke all on function public.usage_status() from public, anon;
grant execute on function public.usage_status() to authenticated;

create or replace function public.usage_guard_message()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- lignes écrites par le serveur (activité des outils, arrivées / départs) : jamais bloquées, sinon plus aucun outil
  -- ne marche et on ne peut plus rien supprimer pour libérer de la place
  if new.kind is distinct from 'msg' then return new; end if;
  if public.usage_full('db') then
    raise exception 'L''espace de l''appli est plein à 90 %% : l''envoi de messages est suspendu. Préviens l''admin.' using errcode = 'P0507';
  end if;
  if new.has_media and public.usage_full('storage') then
    raise exception 'Le stockage de l''appli est plein à 90 %% : l''envoi de photos, vidéos et fichiers est suspendu. Préviens l''admin.' using errcode = 'P0507';
  end if;
  return new;
end $$;
drop trigger if exists usage_guard on public.messages;
create trigger usage_guard before insert on public.messages for each row execute function public.usage_guard_message();

-- Fichiers : refusés à l'envoi quand le stockage est plein (politique restrictive, s'ajoute aux autres)
drop policy if exists "usage not full" on storage.objects;
create policy "usage not full" on storage.objects as restrictive for insert to authenticated
  with check (not public.usage_full('storage'));


-- #####################################################################
-- santa.sql
-- #####################################################################
-- LePtiGrp - Père Noël secret (5e outil du menu ▽) : tirage au sort où chacun offre un cadeau à une personne.
-- Partagé comme les autres outils (moi seul / une conv / avec des amis). Chacun peut écrire ses idées de cadeau.
-- Le tirage est fait par le serveur (draw_santa) et rangé dans santa_pairs : chacun ne peut lire QUE sa propre
-- cible (RLS giver = auth.uid()), même pas le créateur du tirage.
-- Personnes sans l'appli (santa_guests) : ajoutées par l'organisateur avec leur mail, elles reçoivent leur cible par mail.
-- Exclusions (santa_exclusions) : « X ne tire pas Y », visibles seulement par l'organisateur.
-- À lancer après tools.sql, activity.sql, push.sql, calendar.sql et tool_rights.sql (relançable sans risque), puis security.sql.

create table if not exists public.santas (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references public.profiles on delete cascade,
  conversation_id uuid references public.conversations on delete cascade,
  participants    uuid[] not null default array[auth.uid()],
  title           text not null check (char_length(title) between 1 and 60),
  budget          text check (char_length(budget) <= 30),   -- texte libre (« 20 € », « 15-25 € »)
  exchange_day    date,                                     -- jour de l'échange des cadeaux (facultatif)
  drawn_at        timestamptz,                              -- null tant que le tirage n'est pas fait
  created_at      timestamptz not null default now()
);
create index if not exists santas_conv_idx on public.santas (conversation_id);

-- Qui participe (avant le tirage : chacun peut entrer / sortir ; le créateur peut ajouter ou retirer)
create table if not exists public.santa_players (
  santa_id uuid not null references public.santas on delete cascade,
  user_id  uuid not null references public.profiles on delete cascade,
  wish     text check (char_length(wish) <= 300),           -- idées de cadeau, visibles par tous les participants
  at       timestamptz not null default now(),
  primary key (santa_id, user_id)
);

-- Résultat du tirage : lisible seulement par celui qui offre
create table if not exists public.santa_pairs (
  santa_id uuid not null references public.santas on delete cascade,
  giver    uuid not null references public.profiles on delete cascade,
  receiver uuid not null references public.profiles on delete cascade,
  primary key (santa_id, giver)
);

-- Personnes sans l'appli : le nom est visible par tous les participants, l'adresse (table à part) par l'organisateur seul
create table if not exists public.santa_guests (
  id       uuid primary key default gen_random_uuid(),
  santa_id uuid not null references public.santas on delete cascade,
  name     text not null check (char_length(name) between 1 and 40),
  at       timestamptz not null default now()
);
create index if not exists santa_guests_santa_idx on public.santa_guests (santa_id);
create table if not exists public.santa_guest_mails (
  guest_id uuid primary key references public.santa_guests on delete cascade,
  santa_id uuid not null references public.santas on delete cascade,
  email    text not null check (char_length(email) <= 254 and email ~ '^[^[:space:]@<>,;"]+@[^[:space:]@<>,;"]+[.][^[:space:]@<>,;"]+$'),
  status   text check (status in ('pending', 'sent', 'error')),  -- null = pas encore de tirage
  error    text,
  sends    int not null default 0,                               -- nombre d'envois (limité : voir queue_santa_mails)
  sent_at  timestamptz
);
create unique index if not exists santa_guest_mails_once on public.santa_guest_mails (santa_id, lower(email));

-- Le tirage accepte aussi des personnes sans l'appli, des deux côtés
alter table public.santa_pairs drop constraint if exists santa_pairs_pkey;
alter table public.santa_pairs alter column giver drop not null, alter column receiver drop not null;
alter table public.santa_pairs add column if not exists giver_guest uuid references public.santa_guests on delete cascade;
alter table public.santa_pairs add column if not exists receiver_guest uuid references public.santa_guests on delete cascade;
alter table public.santa_pairs drop constraint if exists santa_pairs_who;
alter table public.santa_pairs add constraint santa_pairs_who
  check (num_nonnulls(giver, giver_guest) = 1 and num_nonnulls(receiver, receiver_guest) = 1);
create unique index if not exists santa_pairs_giver on public.santa_pairs (santa_id, giver);
create unique index if not exists santa_pairs_giver_guest on public.santa_pairs (santa_id, giver_guest);

-- Exclusions : `giver` ne peut pas tirer `receiver` (compte ou personne sans l'appli, d'où l'absence de clé étrangère)
create table if not exists public.santa_exclusions (
  santa_id uuid not null references public.santas on delete cascade,
  giver    uuid not null,
  receiver uuid not null,
  primary key (santa_id, giver, receiver),
  check (giver <> receiver)
);

-- ---------- Fonctions d'accès -----------------------------------------
create or replace function public.can_access_santa(s uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select tool_access(conversation_id, participants) from santas where id = s), false)
$$;

-- `u` peut-il participer ? (membre de la conv, ou parmi les amis choisis)
create or replace function public.santa_can_play(s uuid, u uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select case when conversation_id is not null
      then exists (select 1 from members m where m.conversation_id = santas.conversation_id and m.user_id = u)
      else u = any(participants) end from santas where id = s), false)
$$;

-- Organisateur : le créateur (tant qu'il a encore accès), ou un super admin du groupe
create or replace function public.santa_admin(s uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (owner_id = auth.uid() and tool_access(conversation_id, participants)) or (conversation_id is not null and my_role(conversation_id) = 'super_admin')
                   from santas where id = s), false)
$$;

create or replace function public.santa_open(s uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select drawn_at is null from santas where id = s), false)
$$;

-- `u` (compte ou personne sans l'appli) est-il dans ce tirage ?
create or replace function public.santa_has(s uuid, u uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from santa_players where santa_id = s and user_id = u)
      or exists (select 1 from santa_guests where santa_id = s and id = u)
$$;
revoke all on function public.santa_has(uuid, uuid) from public, anon;
grant execute on function public.santa_has(uuid, uuid) to authenticated;

-- ---------- RLS ------------------------------------------------------
alter table public.santas enable row level security;
drop policy if exists "santas read" on public.santas;
create policy "santas read" on public.santas for select to authenticated using (public.tool_access(conversation_id, participants));
drop policy if exists "santas create" on public.santas;
create policy "santas create" on public.santas for insert to authenticated with check (public.tool_create_ok(owner_id, conversation_id, participants) and drawn_at is null);
drop policy if exists "santas edit" on public.santas;
create policy "santas edit" on public.santas for update to authenticated using (public.tool_access(conversation_id, participants)) with check (public.tool_access(conversation_id, participants));
drop policy if exists "santas delete" on public.santas;
create policy "santas delete" on public.santas for delete to authenticated using (public.tool_access(conversation_id, participants));
grant select, insert, delete on public.santas to authenticated;
revoke update on public.santas from authenticated;
grant update (title, budget, exchange_day) on public.santas to authenticated;  -- drawn_at : seulement via draw_santa / reset_santa

alter table public.santa_players enable row level security;
drop policy if exists "santa players read" on public.santa_players;
create policy "santa players read" on public.santa_players for select to authenticated using (public.can_access_santa(santa_id));
drop policy if exists "santa players join" on public.santa_players;
create policy "santa players join" on public.santa_players for insert to authenticated
  with check ((user_id = auth.uid() or public.santa_admin(santa_id)) and public.santa_can_play(santa_id, user_id) and public.santa_open(santa_id));
drop policy if exists "santa players leave" on public.santa_players;
create policy "santa players leave" on public.santa_players for delete to authenticated
  using ((user_id = auth.uid() or public.santa_admin(santa_id)) and public.santa_open(santa_id));
drop policy if exists "santa players wish" on public.santa_players;
create policy "santa players wish" on public.santa_players for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, delete on public.santa_players to authenticated;
revoke update on public.santa_players from authenticated;
grant update (wish) on public.santa_players to authenticated;

alter table public.santa_pairs enable row level security;
drop policy if exists "santa pairs mine" on public.santa_pairs;
create policy "santa pairs mine" on public.santa_pairs for select to authenticated using (giver = auth.uid());
revoke all on public.santa_pairs from anon, authenticated;
grant select on public.santa_pairs to authenticated;  -- écrit seulement par draw_santa

-- Personnes sans l'appli : ajoutées par add_santa_guest, retirées par l'organisateur avant le tirage
alter table public.santa_guests enable row level security;
drop policy if exists "santa guests read" on public.santa_guests;
create policy "santa guests read" on public.santa_guests for select to authenticated using (public.can_access_santa(santa_id));
drop policy if exists "santa guests remove" on public.santa_guests;
create policy "santa guests remove" on public.santa_guests for delete to authenticated using (public.santa_admin(santa_id) and public.santa_open(santa_id));
revoke all on public.santa_guests from anon, authenticated;
grant select, delete on public.santa_guests to authenticated;

alter table public.santa_guest_mails enable row level security;
drop policy if exists "santa guest mails read" on public.santa_guest_mails;
create policy "santa guest mails read" on public.santa_guest_mails for select to authenticated using (public.santa_admin(santa_id));
revoke all on public.santa_guest_mails from anon, authenticated;
grant select on public.santa_guest_mails to authenticated;

alter table public.santa_exclusions enable row level security;
drop policy if exists "santa exclusions read" on public.santa_exclusions;
create policy "santa exclusions read" on public.santa_exclusions for select to authenticated using (public.santa_admin(santa_id));
drop policy if exists "santa exclusions add" on public.santa_exclusions;
create policy "santa exclusions add" on public.santa_exclusions for insert to authenticated
  with check (public.santa_admin(santa_id) and public.santa_open(santa_id) and public.santa_has(santa_id, giver) and public.santa_has(santa_id, receiver));
drop policy if exists "santa exclusions remove" on public.santa_exclusions;
create policy "santa exclusions remove" on public.santa_exclusions for delete to authenticated using (public.santa_admin(santa_id) and public.santa_open(santa_id));
revoke all on public.santa_exclusions from anon, authenticated;
grant select, insert, delete on public.santa_exclusions to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table public.santas; exception when others then null; end;
  begin alter publication supabase_realtime add table public.santa_players; exception when others then null; end;
  begin alter publication supabase_realtime add table public.santa_guests; exception when others then null; end;
  begin alter publication supabase_realtime add table public.santa_guest_mails; exception when others then null; end;
end $$;

-- ---------- Participants de départ : tout le monde (membres de la conv, ou amis choisis) ----------
create or replace function public.santa_seed_players()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.conversation_id is not null then
    insert into santa_players (santa_id, user_id) select new.id, user_id from members where conversation_id = new.conversation_id
      on conflict do nothing;
  else
    insert into santa_players (santa_id, user_id) select new.id, u from unnest(new.participants) u
      on conflict do nothing;
  end if;
  return null;
end $$;
drop trigger if exists on_santa_seed on public.santas;
create trigger on_santa_seed after insert on public.santas for each row execute function public.santa_seed_players();

-- ---------- Personnes sans l'appli ------------------------------------
create or replace function public.add_santa_guest(s uuid, guest_name text, guest_email text)
returns uuid language plpgsql security definer set search_path = public as $$
declare g uuid; nm text := left(trim(regexp_replace(coalesce(guest_name, ''), '[[:cntrl:]]', '', 'g')), 40); em text := trim(coalesce(guest_email, ''));
begin
  if not santa_admin(s) then raise exception 'Seul l''organisateur peut ajouter quelqu''un par mail'; end if;
  if not santa_open(s) then raise exception 'Le tirage est déjà fait'; end if;
  if nm = '' then raise exception 'Écris son prénom'; end if;
  if em !~ '^[^[:space:]@<>,;"]+@[^[:space:]@<>,;"]+[.][^[:space:]@<>,;"]+$' or char_length(em) > 254 then raise exception 'Adresse mail invalide'; end if;
  if (select count(*) from santa_guests where santa_id = s) >= 30 then raise exception '30 personnes par mail au maximum'; end if;
  if exists (select 1 from santa_guest_mails where santa_id = s and lower(email) = lower(em)) then raise exception 'Cette adresse est déjà dans la liste'; end if;
  insert into santa_guests (santa_id, name) values (s, nm) returning id into g;
  insert into santa_guest_mails (guest_id, santa_id, email) values (g, s, em);
  return g;
end $$;
revoke all on function public.add_santa_guest(uuid, text, text) from public, anon;
grant execute on function public.add_santa_guest(uuid, text, text) to authenticated;

-- Quelqu'un quitte le tirage : ses exclusions partent avec
create or replace function public.santa_drop_exclusions()
returns trigger language plpgsql security definer set search_path = public as $$
declare who uuid := (case when tg_table_name = 'santa_guests' then to_jsonb(old)->>'id' else to_jsonb(old)->>'user_id' end)::uuid;
begin
  delete from santa_exclusions where santa_id = old.santa_id and who in (giver, receiver);
  return null;
end $$;
revoke all on function public.santa_drop_exclusions() from public, anon, authenticated;
drop trigger if exists on_santa_leave on public.santa_players;
create trigger on_santa_leave after delete on public.santa_players for each row execute function public.santa_drop_exclusions();
drop trigger if exists on_santa_leave on public.santa_guests;
create trigger on_santa_leave after delete on public.santa_guests for each row execute function public.santa_drop_exclusions();

-- ---------- Tirage au sort --------------------------------------------
-- 1. Mélange les participants en un seul cercle (chacun offre au suivant), en recommençant tant qu'une exclusion est touchée.
-- 2. Exclusions trop serrées pour un cercle : recherche exacte (couplage), où deux personnes peuvent s'offrir l'une à l'autre.
-- 3. Toujours rien : aucun tirage n'est possible, on le dit.
create or replace function public.draw_santa(s uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  p uuid[]; n int; i int; j int; t int; ok boolean;
  bad boolean[];        -- bad[(i-1)*n + j] : i ne peut pas offrir à j
  o int[];              -- ordre du cercle
  target int[];         -- target[i] = j : i offre à j
  giver_of int[];       -- l'inverse
  reached_by int[]; queue int[]; u int; head int; free_one int; nxt int;
begin
  if not santa_admin(s) then raise exception 'Seul l''organisateur peut lancer le tirage'; end if;
  perform 1 from santas where id = s and drawn_at is null for update;
  if not found then raise exception 'Le tirage est déjà fait'; end if;
  -- (partout ici : « x := (select …) » et pas « select … into x », que l'éditeur SQL de Supabase prend pour une création de table)
  p := (select array_agg(x.id order by random())
    from (select user_id as id from santa_players where santa_id = s union all select id from santa_guests where santa_id = s) x);
  n := coalesce(cardinality(p), 0);
  if n < 3 then raise exception 'Il faut au moins 3 participants'; end if;

  bad := (select array_agg(a = b or exists (select 1 from santa_exclusions e where e.santa_id = s and e.giver = p[a] and e.receiver = p[b]) order by a, b)
    from generate_series(1, n) a, generate_series(1, n) b);

  for t in 1..300 loop
    o := (select array_agg(k order by random()) from generate_series(1, n) k);
    ok := true;
    for i in 1..n loop
      if bad[(o[i] - 1) * n + o[(i % n) + 1]] then ok := false; exit; end if;
    end loop;
    exit when ok;
  end loop;

  target := array_fill(0, array[n]);
  if ok then
    for i in 1..n loop target[o[i]] := o[(i % n) + 1]; end loop;
  else
    giver_of := array_fill(0, array[n]);
    for i in 1..n loop
      reached_by := array_fill(0, array[n]); queue := array[i]; head := 1; free_one := 0;
      while free_one = 0 and head <= cardinality(queue) loop
        u := queue[head]; head := head + 1;
        for j in select k from generate_series(1, n) k order by random() loop
          if reached_by[j] <> 0 or bad[(u - 1) * n + j] then continue; end if;
          reached_by[j] := u;
          if giver_of[j] = 0 then free_one := j; exit; end if;
          queue := queue || giver_of[j];
        end loop;
      end loop;
      if free_one = 0 then raise exception 'Aucun tirage possible avec ces exclusions : retires-en au moins une.'; end if;
      loop  -- remonte le chemin en décalant les cibles déjà données
        u := reached_by[free_one]; nxt := target[u];
        giver_of[free_one] := u; target[u] := free_one;
        exit when u = i;
        free_one := nxt;
      end loop;
    end loop;
  end if;

  delete from santa_pairs where santa_id = s;
  insert into santa_pairs (santa_id, giver, giver_guest, receiver, receiver_guest)
    select s, case when gg.id is null then p[k] end, gg.id, case when rg.id is null then p[target[k]] end, rg.id
      from generate_series(1, n) k
      left join santa_guests gg on gg.id = p[k]
      left join santa_guests rg on rg.id = p[target[k]];
  perform set_config('leptigrp.santa', 'on', true);
  update santas set drawn_at = now() where id = s;
  perform set_config('leptigrp.santa', '', true);
  perform queue_santa_mails(s, null);
end $$;

-- Demande l'envoi des mails du tirage (à tous, ou à une seule personne). L'envoi est fait par la fonction push
-- (event 'santa_mails'), qui note le résultat dans santa_guest_mails. 10 envois au plus par personne.
create or replace function public.queue_santa_mails(s uuid, only_guest uuid)
returns void language plpgsql security definer set search_path = public as $$
declare secret text;
begin
  update santa_guest_mails set status = 'error', error = 'Trop d''envois à cette adresse'
   where santa_id = s and (only_guest is null or guest_id = only_guest) and sends >= 10;
  update santa_guest_mails set status = 'pending', error = null, sent_at = null, sends = sends + 1
   where santa_id = s and (only_guest is null or guest_id = only_guest) and sends < 10;
  if not found then return; end if;
  secret := (select decrypted_secret from vault.decrypted_secrets where name = 'push_secret');
  if secret is null then return; end if;
  perform net.http_post(
    url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
    body := jsonb_build_object('event', 'santa_mails', 'santa_id', s));
end $$;
revoke all on function public.queue_santa_mails(uuid, uuid) from public, anon, authenticated;

-- Après le tirage : renvoyer le mail d'une personne, en corrigeant son adresse si besoin (la cible ne change pas)
create or replace function public.resend_santa_mail(g uuid, new_email text)
returns void language plpgsql security definer set search_path = public as $$
declare s uuid; em text := trim(coalesce(new_email, ''));
begin
  s := (select santa_id from santa_guests where id = g);
  if s is null or not santa_admin(s) then raise exception 'Seul l''organisateur peut renvoyer le mail'; end if;
  if santa_open(s) then raise exception 'Le tirage n''est pas encore fait'; end if;
  if em !~ '^[^[:space:]@<>,;"]+@[^[:space:]@<>,;"]+[.][^[:space:]@<>,;"]+$' or char_length(em) > 254 then raise exception 'Adresse mail invalide'; end if;
  if exists (select 1 from santa_guest_mails where santa_id = s and guest_id <> g and lower(email) = lower(em)) then raise exception 'Cette adresse est déjà dans la liste'; end if;
  update santa_guest_mails set email = em where guest_id = g;
  perform queue_santa_mails(s, g);
end $$;
revoke all on function public.resend_santa_mail(uuid, text) from public, anon;
grant execute on function public.resend_santa_mail(uuid, text) to authenticated;

-- Annule le tirage (pour ajouter quelqu'un, ou le refaire) : les cibles sont effacées
create or replace function public.reset_santa(s uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not santa_admin(s) then raise exception 'Seul l''organisateur peut annuler le tirage'; end if;
  delete from santa_pairs where santa_id = s;
  update santa_guest_mails set status = null, error = null, sent_at = null where santa_id = s;
  perform set_config('leptigrp.santa', 'on', true);
  update santas set drawn_at = null where id = s and drawn_at is not null;
  perform set_config('leptigrp.santa', '', true);
end $$;

-- Garde-fou (même si grants.sql rouvre toutes les colonnes) : drawn_at ne change que par draw_santa / reset_santa,
-- et une ligne de participant ne change pas de tirage ni de personne.
create or replace function public.santa_guard()
returns trigger language plpgsql as $$
begin
  if tg_table_name = 'santas' then
    if new.drawn_at is distinct from old.drawn_at and coalesce(current_setting('leptigrp.santa', true), '') <> 'on' then
      raise exception 'Le tirage se lance avec le bouton « Lancer le tirage »';
    end if;
  elsif (new.santa_id, new.user_id) is distinct from (old.santa_id, old.user_id) then
    raise exception 'Modification interdite';
  end if;
  return new;
end $$;
drop trigger if exists santa_guard on public.santas;
create trigger santa_guard before update on public.santas for each row execute function public.santa_guard();
drop trigger if exists santa_guard on public.santa_players;
create trigger santa_guard before update on public.santa_players for each row execute function public.santa_guard();

revoke all on function public.draw_santa(uuid), public.reset_santa(uuid) from public, anon;
grant execute on function public.draw_santa(uuid), public.reset_santa(uuid) to authenticated;

-- ---------- Droits par outil dans un groupe (tool_rights.sql) ----------
-- Créer / renommer / supprimer = permission tool_santa ; participer et écrire ses idées restent libres.
do $$ begin
  if to_regprocedure('public.guard_tool()') is not null then
    drop trigger if exists guard_tool on public.santas;
    create trigger guard_tool before insert or update or delete on public.santas for each row execute function public.guard_tool('santa');
  end if;
end $$;

-- ---------- Activité dans le chat (outil 'santa') ---------------------
alter table public.messages drop constraint if exists messages_tool_check;
alter table public.messages add constraint messages_tool_check check (tool in ('list', 'ledger', 'poll', 'event', 'santa'));

-- Notifs d'activité du Père Noël secret activées par défaut (une seule fois : ne réactive pas un choix de l'utilisateur)
do $$ begin
  if pg_get_expr((select adbin from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
                   where d.adrelid = 'public.profiles'::regclass and a.attname = 'notify_tools_default'), 'public.profiles'::regclass) not like '%santa%' then
    alter table public.profiles alter column notify_tools_default set default '{list,poll,ledger,event,santa}';
    update public.profiles set notify_tools_default = notify_tools_default || '{santa}' where not ('santa' = any(notify_tools_default));
    update public.members set notify_tools = notify_tools || '{santa}' where notify_tools is not null and not ('santa' = any(notify_tools));
  end if;
end $$;

create or replace function public.santa_line(s santas)
returns text language sql immutable as $$
  select concat_ws(' · ', nullif('💶 ' || coalesce(s.budget, ''), '💶 '), '📅 ' || to_char(s.exchange_day, 'FMDD/MM'))
$$;

create or replace function public.activity_santa()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.conversation_id is null then return null; end if;
  if tg_op = 'INSERT' then
    perform log_activity(new.conversation_id, 'santa', new.id, new.title, '🎅 Nouveau Père Noël secret' || coalesce(' · ' || nullif(santa_line(new), ''), ''));
  elsif new.drawn_at is not null and old.drawn_at is null then
    perform log_activity(new.conversation_id, 'santa', new.id, new.title, '🎁 Tirage fait : chacun découvre en secret à qui il offre');
  elsif new.drawn_at is null and old.drawn_at is not null then
    perform log_activity(new.conversation_id, 'santa', new.id, new.title, '↺ Tirage annulé');
  elsif (new.title, new.budget, new.exchange_day) is distinct from (old.title, old.budget, old.exchange_day) then
    perform log_activity(new.conversation_id, 'santa', new.id, new.title, '✎ ' || coalesce(nullif(santa_line(new), ''), new.title));
  end if;
  return null;
end $$;
drop trigger if exists on_santa_activity on public.santas;
create trigger on_santa_activity after insert or update of title, budget, exchange_day, drawn_at on public.santas
  for each row execute function public.activity_santa();

create or replace function public.activity_santa_player()
returns trigger language plpgsql security definer set search_path = public as $$
declare s santas; who text; r santa_players := coalesce(new, old);
begin
  if pg_trigger_depth() > 1 then return null; end if;  -- participants de départ, suppressions en cascade
  select * into s from santas where id = r.santa_id;
  if s.conversation_id is null then return null; end if;
  if tg_op = 'UPDATE' then
    if new.wish is not distinct from old.wish then return null; end if;
    perform log_activity(s.conversation_id, 'santa', s.id, s.title, '✎ a mis à jour ses idées de cadeau');
    return null;
  end if;
  select display_name into who from profiles where id = r.user_id;
  perform log_activity(s.conversation_id, 'santa', s.id, s.title, case
    when tg_op = 'INSERT' and r.user_id = auth.uid() then '+ participe'
    when tg_op = 'INSERT' then '+ ' || who
    when r.user_id = auth.uid() then '− ne participe plus'
    else '− ' || who end);
  return null;
end $$;
drop trigger if exists on_santa_player_activity on public.santa_players;
create trigger on_santa_player_activity after insert or update or delete on public.santa_players
  for each row execute function public.activity_santa_player();

-- Personne sans l'appli ajoutée / retirée (jamais son adresse ; les exclusions ne sont pas annoncées)
create or replace function public.activity_santa_guest()
returns trigger language plpgsql security definer set search_path = public as $$
declare s santas; r santa_guests := coalesce(new, old);
begin
  if pg_trigger_depth() > 1 then return null; end if;
  s := (select x from santas x where x.id = r.santa_id);
  if s.conversation_id is null then return null; end if;
  perform log_activity(s.conversation_id, 'santa', s.id, s.title, case when tg_op = 'INSERT' then '+ ' else '− ' end || r.name || ' (par mail)');
  return null;
end $$;
drop trigger if exists on_santa_guest_activity on public.santa_guests;
create trigger on_santa_guest_activity after insert or delete on public.santa_guests
  for each row execute function public.activity_santa_guest();

-- ---------- Tirage « avec des amis » (hors conv) : notif aux participants ----------
create or replace function public.notify_santa_draw()
returns trigger language plpgsql security definer set search_path = public as $$
declare secret text;
begin
  if new.conversation_id is not null or new.drawn_at is null or old.drawn_at is not null then return null; end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is null then return null; end if;
  perform net.http_post(
    url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
    body := jsonb_build_object('event', 'santa', 'santa_id', new.id, 'actor', auth.uid()));
  return null;
end $$;
drop trigger if exists on_santa_draw on public.santas;
create trigger on_santa_draw after update of drawn_at on public.santas
  for each row execute function public.notify_santa_draw();

revoke all on function public.santa_seed_players(), public.activity_santa(), public.activity_santa_player(), public.activity_santa_guest(), public.notify_santa_draw()
  from public, anon, authenticated;

-- La fonction push lit ces tables (sinon « permission denied » pour service_role)
grant all on public.santas, public.santa_players, public.santa_pairs, public.santa_guests, public.santa_guest_mails, public.santa_exclusions to service_role;


-- #####################################################################
-- deleted.sql
-- #####################################################################
-- LePtiGrp - message supprimé = trace « Message supprimé » au lieu de disparaître
-- À lancer après e2ee.sql, media.sql, permissions.sql, cleanup.sql et reactions.sql (relançable).
--
-- Le message reste à sa place mais vidé : plus de texte (ni chiffré ni en clair), plus de photo,
-- plus de réactions ni d'épinglage. Seuls restent l'auteur, l'heure et qui l'a supprimé.
-- La photo éventuelle est effacée du stockage par la fonction push (event 'purge_file').

alter table public.messages add column if not exists deleted_at timestamptz;
alter table public.messages add column if not exists deleted_by uuid references public.profiles on delete set null;

alter table public.messages drop constraint if exists messages_content_check;
alter table public.messages add constraint messages_content_check check (
  (ciphertext is null and content is not null and length(content) between 1 and 4000)
  or (ciphertext is not null and content is null and epoch is not null and client_id is not null and length(ciphertext) <= 24000)
  or (deleted_at is not null and ciphertext is null and content is null)
);

create or replace function public.delete_message(msg bigint)
returns void language plpgsql security definer set search_path = public as $$
declare m messages; secret text;
begin
  select * into m from messages where id = msg;
  if not found or m.deleted_at is not null then return; end if;
  -- coalesce : un message sans auteur (NULL = moi vaut NULL) ne doit pas passer le contrôle (audit 10/12)
  if not (coalesce(m.author_id = auth.uid(), false) or coalesce(public.can(m.conversation_id, 'delete_others'), false)) then
    raise exception 'Tu ne peux supprimer que tes messages';
  end if;
  -- un message épinglé est d'abord désépinglé (sans passer par « update of pinned_at » s'il ne l'était pas : pas de notif)
  if m.pinned_at is not null then
    update messages set pinned_at = null, pinned_until = null, pinned_by = null where id = msg;
  end if;
  update messages set content = null, ciphertext = null, has_media = false, mentions = '{}', mention_all = false,
         poll_id = null, deleted_at = now(), deleted_by = auth.uid()
   where id = msg;
  delete from message_reactions where message_id = msg;
  -- photo : fichier media/<conv>/<client_id>
  if m.has_media and m.client_id is not null then
    select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
    if secret is not null then
      perform net.http_post(
        url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
        body := jsonb_build_object('event', 'purge_file', 'conv', m.conversation_id, 'file', m.client_id)
      );
    end if;
  end if;
end $$;
revoke all on function public.delete_message(bigint) from public, anon;
grant execute on function public.delete_message(bigint) to authenticated;


-- #####################################################################
-- share.sql
-- #####################################################################
-- LePtiGrp - partager un outil après sa création (pense-bête, comptes, sondage, événement)
-- Seulement s'il n'est PAS lié à une conv (Moi seul ou Avec des amis). On ajoute des amis, on n'en retire pas.
-- Les participants restent non modifiables en direct (security.sql) : tout passe par share_tool().
-- Relançable. À lancer après tools.sql et calendar.sql.

create or replace function public.share_tool(kind text, tool uuid, add uuid[])
returns uuid[] language plpgsql security definer set search_path = public as $$
declare
  tbl text := case kind when 'notes' then 'lists' when 'accounts' then 'ledgers' when 'polls' then 'polls' when 'calendar' then 'events' end;
  conv uuid; parts uuid[]; added uuid[];
begin
  if tbl is null then raise exception 'Outil inconnu'; end if;
  execute format('select conversation_id, participants from %I where id = $1 for update', tbl) into conv, parts using tool;
  if parts is null or not (auth.uid() = any(parts)) then raise exception 'Introuvable ou pas d''accès'; end if;
  if conv is not null then raise exception 'Lié à une conversation : ce sont ses membres qui y ont accès'; end if;
  select coalesce(array_agg(distinct p), '{}') into added from unnest(add) p where not p = any(parts);
  if cardinality(added) = 0 then return parts; end if;
  if exists (select 1 from unnest(added) p where not is_friend(p)) then raise exception 'Tu ne peux partager qu''avec tes amis'; end if;
  if cardinality(parts) + cardinality(added) > 100 then raise exception 'Trop de participants'; end if;
  parts := parts || added;
  execute format('update %I set participants = $1 where id = $2', tbl) using parts, tool;
  -- carte + notif dans le chat avec chacun des nouveaux venus : trigger de tool-dm.sql
  return parts;
end $$;
revoke all on function public.share_tool(text, uuid, uuid[]) from public, anon;
grant execute on function public.share_tool(text, uuid, uuid[]) to authenticated;

-- Outil où je suis SEUL (Moi seul) : le rattacher à une conv, comme à la création.
-- Seulement si pas déjà lié à une conv et sans autre participant ; il faut être membre de la conv
-- (le trigger guard_tool vérifie en plus le droit « outil » du groupe).
create or replace function public.set_tool_conv(kind text, tool uuid, conv uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  tbl text := case kind when 'notes' then 'lists' when 'accounts' then 'ledgers' when 'polls' then 'polls' when 'calendar' then 'events' end;
  cur uuid; parts uuid[];
begin
  if tbl is null then raise exception 'Outil inconnu'; end if;
  execute format('select conversation_id, participants from %I where id = $1 for update', tbl) into cur, parts using tool;
  if parts is null or not (auth.uid() = any(parts)) then raise exception 'Introuvable ou pas d''accès'; end if;
  if cur is not null then raise exception 'Déjà lié à une conversation'; end if;
  if cardinality(parts) > 1 then raise exception 'Déjà partagé avec des amis'; end if;
  if conv is null or not is_member(conv) then raise exception 'Tu ne fais pas partie de cette conversation'; end if;
  execute format('update %I set conversation_id = $1 where id = $2', tbl) using conv, tool;
end $$;
revoke all on function public.set_tool_conv(text, uuid, uuid) from public, anon;
grant execute on function public.set_tool_conv(text, uuid, uuid) to authenticated;


-- #####################################################################
-- friends.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - amis : l'admin de l'appli est ami avec tout le monde (non retirable)
-- et suggestions d'amis (au moins 3 amis en commun). Relançable sans risque.
-- Prérequis : schema.sql, extras.sql (app_admins). Relancer orphans.sql et circles.sql après.
-- =====================================================================

-- Le compte est-il admin de l'appli ? (lisible par tous : sert à masquer « Retirer des amis »)
create or replace function public.is_admin_user(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_admins where user_id = uid)
$$;
revoke all on function public.is_admin_user(uuid) from public, anon;
grant execute on function public.is_admin_user(uuid) to authenticated;

create or replace function public.app_admin_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select user_id from app_admins
$$;
revoke all on function public.app_admin_ids() from public, anon;
grant execute on function public.app_admin_ids() to authenticated;

-- Nouveau compte : ami avec chaque admin
create or replace function public.befriend_admins()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into friendships (user_id, friend_id)
  select a.user_id, new.id from app_admins a where a.user_id <> new.id
  union all
  select new.id, a.user_id from app_admins a where a.user_id <> new.id
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists on_profile_befriend_admins on public.profiles;
create trigger on_profile_befriend_admins
  after insert on public.profiles for each row execute function public.befriend_admins();

-- Nouvel admin : ami avec tous les comptes
create or replace function public.admin_befriend_all()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into friendships (user_id, friend_id)
  select new.user_id, p.id from profiles p where p.id <> new.user_id and p.deleted_at is null
  union all
  select p.id, new.user_id from profiles p where p.id <> new.user_id and p.deleted_at is null
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists on_app_admin_befriend on public.app_admins;
create trigger on_app_admin_befriend
  after insert on public.app_admins for each row execute function public.admin_befriend_all();

-- Rattrapage : les comptes existants deviennent amis avec les admins
insert into public.friendships (user_id, friend_id)
select a.user_id, p.id from public.app_admins a join public.profiles p on p.id <> a.user_id and p.deleted_at is null
union all
select p.id, a.user_id from public.app_admins a join public.profiles p on p.id <> a.user_id and p.deleted_at is null
on conflict do nothing;

-- Retirer un ami : jamais l'admin (ni par l'admin)
create or replace function public.remove_friend(friend uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from app_admins where user_id in (friend, auth.uid())) then
    raise exception 'L''admin de l''appli reste ami avec tout le monde';
  end if;
  delete from friendships where (user_id = auth.uid() and friend_id = friend)
                             or (user_id = friend and friend_id = auth.uid());
  delete from friend_tags ft using tags t
   where ft.tag_id = t.id and t.owner_id = auth.uid() and ft.friend_id = friend;
end $$;

-- Suggestions : pas encore amis, au moins 3 amis en commun (l'admin ne compte pas), 3 au plus
create or replace function public.friend_suggestions()
returns table (id uuid, display_name text, avatar_url text, common int)
language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, p.avatar_url, count(*)::int as common
    from friendships mine
    join friendships theirs on theirs.user_id = mine.friend_id
    join profiles p on p.id = theirs.friend_id
   where mine.user_id = auth.uid()
     and mine.friend_id not in (select user_id from app_admins)
     and theirs.friend_id <> auth.uid()
     and p.deleted_at is null
     and p.id not in (select user_id from app_admins)
     and not exists (select 1 from friendships f where f.user_id = auth.uid() and f.friend_id = p.id)
   group by p.id, p.display_name, p.avatar_url
  having count(*) >= 3
   order by count(*) desc, p.display_name
   limit 3
$$;
revoke all on function public.friend_suggestions() from public, anon;
grant execute on function public.friend_suggestions() to authenticated;

-- Ajouter une suggestion (revérifie les 3 amis en commun : pas besoin du code ami)
create or replace function public.add_suggested_friend(who uuid)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select count(*) into n
    from friendships mine join friendships theirs on theirs.user_id = mine.friend_id
   where mine.user_id = auth.uid() and theirs.friend_id = who
     and mine.friend_id not in (select user_id from app_admins);
  if who = auth.uid() or n < 3 or not exists (select 1 from profiles where id = who and deleted_at is null) then
    raise exception 'Suggestion indisponible';
  end if;
  insert into friendships (user_id, friend_id) values (auth.uid(), who), (who, auth.uid()) on conflict do nothing;
  return n;
end $$;
revoke all on function public.add_suggested_friend(uuid) from public, anon;
grant execute on function public.add_suggested_friend(uuid) to authenticated;


-- #####################################################################
-- circles.sql
-- #####################################################################
-- LePtiGrp - liens « cercle d'amis » : un admin de l'appli crée un lien ; chaque personne qui l'ouvre
-- devient amie avec toutes celles qui l'ont ouvert avant (et donc avec celles d'après).
-- À lancer après extras.sql (is_app_admin) ; relançable. Relancer security.sql ensuite.
-- Ouverts à tous : chacun crée ses cercles ; créateur et membres les gèrent (l'admin voit tout).

create table if not exists public.friend_circles (
  id         uuid primary key default gen_random_uuid(),
  token      text not null unique default substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 18),
  name       text not null check (char_length(name) between 1 and 40),
  active     boolean not null default true,
  created_by uuid references public.profiles on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create table if not exists public.circle_members (
  circle_id uuid not null references public.friend_circles on delete cascade,
  user_id   uuid not null references public.profiles on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (circle_id, user_id)
);
-- Aucun accès direct : tout passe par les fonctions ci-dessous
alter table public.friend_circles enable row level security;
alter table public.circle_members enable row level security;
revoke all on public.friend_circles, public.circle_members from anon, authenticated;

-- Couleur du cercle, la même pour tous ses membres (les cercles s'affichent en couleur sur les amis)
alter table public.friend_circles add column if not exists color text check (color ~ '^#[0-9a-f]{6}$');
update public.friend_circles c set color = x.color
  from (select id, (array['#2563eb','#f59e0b','#10b981','#ec4899','#ef4444','#14b8a6','#8b5cf6'])[1 + (row_number() over (order by created_at) - 1) % 7] as color
          from public.friend_circles) x
 where x.id = c.id and c.color is null;

-- Qui peut gérer un cercle : son créateur, ses membres (une modif vaut pour tout le monde) et l'admin de l'appli
create or replace function public.circle_can(circle uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select is_app_admin()
      or exists (select 1 from friend_circles where id = circle and created_by = auth.uid())
      or exists (select 1 from circle_members where circle_id = circle and user_id = auth.uid())
$$;
revoke all on function public.circle_can(uuid) from public, anon;
grant execute on function public.circle_can(uuid) to authenticated;

-- Tout le monde peut créer un cercle ; son créateur en fait partie d'office
create or replace function public.create_circle(circle_name text)
returns public.friend_circles language plpgsql security definer set search_path = public, extensions as $$
declare c friend_circles;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if coalesce(trim(circle_name), '') = '' or char_length(trim(circle_name)) > 40 then raise exception 'Nom invalide'; end if;
  -- couleur la moins utilisée parmi mes cercles
  insert into friend_circles (name, created_by, color) values (trim(circle_name), auth.uid(),
    (select p.color from unnest(array['#2563eb','#f59e0b','#10b981','#ec4899','#ef4444','#14b8a6','#8b5cf6']) with ordinality p(color, n)
      order by (select count(*) from friend_circles f join circle_members m on m.circle_id = f.id
                 where m.user_id = auth.uid() and f.color = p.color), p.n limit 1))
    returning * into c;
  insert into circle_members (circle_id, user_id) values (c.id, auth.uid()) on conflict do nothing;
  return c;
end $$;

-- Mes cercles (l'admin les voit tous : mine = j'en suis membre)
-- member_ids : seulement moi et mes amis, comme circle_people ; members compte tout le monde
drop function if exists public.list_circles();
create or replace function public.list_circles()
returns table (id uuid, token text, name text, active boolean, created_at timestamptz, members int, color text, mine boolean, member_ids uuid[])
language plpgsql stable security definer set search_path = public as $$
begin
  return query select c.id, c.token, c.name, c.active, c.created_at,
    (select count(*)::int from circle_members m where m.circle_id = c.id), c.color,
    exists (select 1 from circle_members m where m.circle_id = c.id and m.user_id = auth.uid()),
    array(select m.user_id from circle_members m where m.circle_id = c.id and (m.user_id = auth.uid()
      or exists (select 1 from friendships f where f.user_id = auth.uid() and f.friend_id = m.user_id)))
    from friend_circles c where circle_can(c.id) order by c.created_at desc;
end $$;

create or replace function public.set_circle_active(circle uuid, on_ boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not circle_can(circle) then raise exception 'Cercle introuvable'; end if;
  update friend_circles set active = on_ where id = circle;
end $$;

create or replace function public.rename_circle(circle uuid, circle_name text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not circle_can(circle) then raise exception 'Cercle introuvable'; end if;
  if coalesce(trim(circle_name), '') = '' or char_length(trim(circle_name)) > 40 then raise exception 'Nom invalide'; end if;
  update friend_circles set name = trim(circle_name) where id = circle;
end $$;
revoke all on function public.rename_circle(uuid, text) from public, anon;
grant execute on function public.rename_circle(uuid, text) to authenticated;

create or replace function public.set_circle_color(circle uuid, circle_color text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not circle_can(circle) then raise exception 'Cercle introuvable'; end if;
  if circle_color is null or circle_color !~ '^#[0-9a-f]{6}$' then raise exception 'Couleur invalide'; end if;
  update friend_circles set color = circle_color where id = circle;
end $$;
revoke all on function public.set_circle_color(uuid, text) from public, anon;
grant execute on function public.set_circle_color(uuid, text) to authenticated;

create or replace function public.delete_circle(circle uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not circle_can(circle) then raise exception 'Cercle introuvable'; end if;
  delete from friend_circles where id = circle;
end $$;

create or replace function public.circle_enroll(circle uuid, who uuid)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into circle_members (circle_id, user_id) values (circle, who) on conflict do nothing;
  with others as (
    select m.user_id from circle_members m join profiles p on p.id = m.user_id
     where m.circle_id = circle and m.user_id <> who and p.deleted_at is null
       and not exists (select 1 from friendships f where f.user_id = who and f.friend_id = m.user_id)
  ), ins as (
    insert into friendships (user_id, friend_id)
    select who, user_id from others union all select user_id, who from others
    on conflict do nothing returning 1
  )
  select count(*) / 2 into n from ins;
  return n;
end $$;
revoke all on function public.circle_enroll(uuid, uuid) from public, anon, authenticated;

create or replace function public.join_circle(circle_token text)
returns table (name text, new_friends int)
language plpgsql security definer set search_path = public as $$
declare c friend_circles; me uuid := auth.uid();
begin
  if me is null then raise exception 'Non connecté'; end if;
  select * into c from friend_circles where token = trim(circle_token);
  if c.id is null then raise exception 'Lien inconnu'; end if;
  if not c.active then raise exception 'Ce lien a été désactivé'; end if;
  return query select c.name, circle_enroll(c.id, me);
end $$;

-- Admin : tous les comptes de l'appli, avec « dans le cercle » ou non
-- Les membres du cercle, et les gens qu'on peut y ajouter : tous les comptes pour l'admin, mes amis sinon
create or replace function public.circle_people(circle uuid)
returns table (id uuid, display_name text, avatar_url text, in_circle boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not circle_can(circle) then raise exception 'Cercle introuvable'; end if;
  return query select p.id, p.display_name, p.avatar_url,
    exists (select 1 from circle_members m where m.circle_id = circle and m.user_id = p.id)
    from profiles p where p.deleted_at is null
      -- seulement moi et mes amis (les autres membres du cercle restent comptés, pas affichés)
      and (p.id = auth.uid()
           or exists (select 1 from friendships f where f.user_id = auth.uid() and f.friend_id = p.id))
    order by p.display_name;
end $$;

-- Ajouter à la main (même effet que le lien, même désactivé) : un ami, ou n'importe qui pour l'admin
create or replace function public.circle_add(circle uuid, who uuid)
returns int language plpgsql security definer set search_path = public as $$
begin
  if not circle_can(circle) then raise exception 'Cercle introuvable'; end if;
  if not exists (select 1 from profiles where id = who and deleted_at is null) then raise exception 'Compte introuvable'; end if;
  if not is_app_admin() and who <> auth.uid() and not is_friend(who) then raise exception 'Tu ne peux ajouter que tes amis'; end if;
  return circle_enroll(circle, who);
end $$;

-- Retirer du cercle (les amitiés déjà créées restent)
create or replace function public.circle_remove(circle uuid, who uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not circle_can(circle) then raise exception 'Cercle introuvable'; end if;
  delete from circle_members where circle_id = circle and user_id = who;
end $$;

revoke all on function public.circle_people(uuid), public.circle_add(uuid, uuid), public.circle_remove(uuid, uuid) from public, anon;
grant execute on function public.circle_people(uuid), public.circle_add(uuid, uuid), public.circle_remove(uuid, uuid) to authenticated;

revoke all on function public.create_circle(text), public.list_circles(), public.set_circle_active(uuid, boolean),
  public.delete_circle(uuid), public.join_circle(text) from public, anon;
grant execute on function public.create_circle(text), public.list_circles(), public.set_circle_active(uuid, boolean),
  public.delete_circle(uuid), public.join_circle(text) to authenticated;


-- #####################################################################
-- orphans.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - comptes créés par erreur ou abandonnés (règles ci-dessous). Relançable sans risque.
-- Liste dans /admin > Ménage ; supprimés automatiquement chaque nuit par housekeeping.sql.
-- Prérequis : extras.sql (is_app_admin), account.sql (delete_my_account).
-- =====================================================================
-- La suppression réutilise delete_my_account() (anonymisation, même logique que « Supprimer mon compte ») :
-- on se fait passer pour le compte visé le temps de l'appel, puis on revient à l'admin.

-- Comptes jamais supprimés : Jo et Tibo, et les admins de l'appli
create or replace function public.orphan_protected(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select uid::text like '6e7b30b7%' or uid::text like '75ab0d81%'
      or exists (select 1 from app_admins where user_id = uid)
$$;
revoke all on function public.orphan_protected(uuid) from public, anon, authenticated;

-- Comptes à supprimer (règles de Jo, 14/12). Toujours : créé il y a plus de 30 jours, pas protégé, pas déjà supprimé.
--   1. « Seul ami : l'admin » : aucun ami à part les admins de l'appli, et inactif depuis 30 jours
--      (aucun message envoyé, aucune conv ouverte : members.last_read_at)
--   2. « Aucun message, aucune conv » : n'a jamais envoyé de message et n'est dans aucune conversation
-- Utilisé par la liste de l'admin et par le ménage automatique de la nuit (housekeeping.sql).
create or replace function public.orphan_candidates()
returns table (id uuid, display_name text, email text, created_at timestamptz, last_sign_in_at timestamptz, convs int, reason text)
language sql stable security definer set search_path = public, auth as $$
  select p.id, p.display_name, u.email::text, p.created_at, u.last_sign_in_at,
         (select count(*)::int from members m where m.user_id = p.id),
         case when x.lonely and not x.active then 'Seul ami : l''admin, inactif depuis 30 j'
              else 'Aucun message, aucune conversation' end
    from profiles p
    join auth.users u on u.id = p.id
    cross join lateral (select
      not exists (select 1 from friendships f where f.user_id = p.id
                   and f.friend_id not in (select user_id from app_admins)) as lonely,
      exists (select 1 from messages g where g.author_id = p.id and g.created_at > now() - interval '30 days')
        or exists (select 1 from members m where m.user_id = p.id and m.last_read_at > now() - interval '30 days') as active,
      exists (select 1 from messages g where g.author_id = p.id) as wrote,
      exists (select 1 from members m where m.user_id = p.id) as member) x
   where p.deleted_at is null
     and p.created_at < now() - interval '30 days'
     and not public.orphan_protected(p.id)
     and ((x.lonely and not x.active) or (not x.wrote and not x.member))
   order by p.created_at;
$$;
revoke all on function public.orphan_candidates() from public, anon, authenticated;

drop function if exists public.admin_orphan_accounts();
create function public.admin_orphan_accounts()
returns table (id uuid, display_name text, email text, created_at timestamptz, last_sign_in_at timestamptz, convs int, reason text)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.is_app_admin() then raise exception 'Réservé à l''admin'; end if;
  return query select * from public.orphan_candidates();
end $$;
revoke all on function public.admin_orphan_accounts() from public, anon;
grant execute on function public.admin_orphan_accounts() to authenticated;

-- Supprime les comptes donnés s'ils sont toujours candidats (interne : admin ou ménage de la nuit). Renvoie le nombre supprimé.
create or replace function public.delete_orphans(ids uuid[])
returns int language plpgsql security definer set search_path = public, auth as $$
declare
  admin_sub    text := current_setting('request.jwt.claim.sub', true);
  admin_claims text := current_setting('request.jwt.claims', true);
  target uuid;
  n int := 0;
begin
  for target in select c.id from public.orphan_candidates() c where c.id = any(ids) loop
    -- auth.uid() renvoie maintenant le compte visé
    perform set_config('request.jwt.claim.sub', target::text, true);
    perform set_config('request.jwt.claims',
      jsonb_set(coalesce(nullif(admin_claims, '')::jsonb, '{}'::jsonb), '{sub}', to_jsonb(target::text))::text, true);
    perform public.delete_my_account();
    n := n + 1;
  end loop;
  perform set_config('request.jwt.claim.sub', coalesce(admin_sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(admin_claims, ''), true);
  return n;
end $$;
revoke all on function public.delete_orphans(uuid[]) from public, anon, authenticated;

create or replace function public.admin_delete_orphans(ids uuid[])
returns int language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.is_app_admin() then raise exception 'Réservé à l''admin'; end if;
  return public.delete_orphans(ids);
end $$;
revoke all on function public.admin_delete_orphans(uuid[]) from public, anon;
grant execute on function public.admin_delete_orphans(uuid[]) to authenticated;


-- #####################################################################
-- members.sql
-- #####################################################################
-- LePtiGrp - arrivées / départs dans le chat + historique pour les nouveaux membres
-- À lancer après activity.sql (relançable sans risque).

-- ---------- Messages « X a ajouté Y », « Y a quitté le groupe », « X a exclu Y » ----------
-- Écrits par le serveur (kind = 'member'), en clair, dans les groupes seulement.
alter table public.messages drop constraint if exists messages_kind_check;
alter table public.messages add constraint messages_kind_check check (kind in ('msg', 'activity', 'member'));

-- Même version que dans activity.sql (les deux acceptent 'member')
create or replace function public.messages_require_e2ee()
returns trigger language plpgsql as $$
begin
  if new.kind in ('activity', 'member') then
    if coalesce(current_setting('leptigrp.activity', true), '') <> 'on' then
      raise exception 'Message d''activité réservé au serveur';
    end if;
    return new;
  end if;
  if new.ciphertext is null and new.poll_id is null then
    raise exception 'Les messages doivent être chiffrés : mets l''appli à jour';
  end if;
  return new;
end $$;

create or replace function public.log_member()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r members := coalesce(new, old);
  c conversations;
  actor uuid := auth.uid();
  who text; them text; line text;
begin
  select * into c from conversations where id = r.conversation_id;
  -- conv supprimée (groupe effacé, dernier membre parti) ou conv à deux : rien
  if c.id is null or not c.is_group then return null; end if;
  -- membres ajoutés à la création du groupe (même transaction) : rien
  if tg_op = 'INSERT' and c.created_at >= now() then return null; end if;
  select coalesce(display_name, '?') into them from profiles where id = r.user_id;
  select coalesce(display_name, '?') into who from profiles where id = actor;
  them := coalesce(them, '?'); who := coalesce(who, '?');
  line := case
    when tg_op = 'INSERT' and (actor is null or actor = r.user_id) then them || ' a rejoint le groupe'
    when tg_op = 'INSERT' then who || ' a ajouté ' || them
    when actor is null or actor = r.user_id then them || ' a quitté le groupe'
    else who || ' a exclu ' || them
  end;
  perform set_config('leptigrp.activity', 'on', true);
  insert into messages (conversation_id, author_id, content, kind, mentions, mention_all)
  values (c.id, actor, line, 'member', '{}', false);
  perform set_config('leptigrp.activity', '', true);
  return null;
end $$;
revoke all on function public.log_member() from public, anon, authenticated;
-- nom après on_member_gone : la conv vidée est déjà supprimée quand celui-ci passe
drop trigger if exists on_member_log on public.members;
create trigger on_member_log after insert or delete on public.members
  for each row execute function public.log_member();

-- ---------- Historique pour les nouveaux membres (réglage du groupe, admins, désactivé par défaut) ----------
-- Quand c'est activé, le téléphone d'un membre scelle les clés des anciennes epochs pour les nouveaux.
-- Le serveur ne voit toujours que des clés scellées. Une clé fausse ne permet rien : chaque message
-- est signé par son auteur, et un message qui ne s'ouvre pas avec la clé reste simplement verrouillé.
alter table public.conversations add column if not exists share_history boolean not null default true;

create or replace function public.set_share_history(conv uuid, on_ boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(public.my_role(conv), 'member') not in ('admin', 'super_admin') then raise exception 'Réservé aux admins'; end if;
  update conversations set share_history = on_ where id = conv and is_group;
end $$;
revoke all on function public.set_share_history(uuid, boolean) from public, anon;
grant execute on function public.set_share_history(uuid, boolean) to authenticated;

create table if not exists public.conv_key_shares (
  conversation_id uuid not null references public.conversations on delete cascade,
  epoch           int  not null,
  user_id         uuid not null references public.profiles on delete cascade,
  pk              text not null,   -- clé X25519 du destinataire
  k               text not null,   -- clé de l'epoch scellée pour lui (crypto_box_seal)
  created_by      uuid not null default auth.uid(),
  created_at      timestamptz not null default now(),
  primary key (conversation_id, epoch, user_id),
  foreign key (conversation_id, epoch) references public.conv_epochs on delete cascade
);
-- Plusieurs membres peuvent partager la même clé avec un nouveau (une copie chacun) : un membre malveillant qui
-- envoie une fausse clé en premier ne prive plus le nouveau de l'historique (le téléphone essaie chaque copie
-- et garde celle qui déchiffre vraiment les messages de l'epoch).
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'conv_key_shares_pkey'
                 and pg_get_constraintdef(oid) ilike '%created_by%') then
    alter table public.conv_key_shares drop constraint if exists conv_key_shares_pkey;
    alter table public.conv_key_shares add primary key (conversation_id, epoch, user_id, created_by);
  end if;
end $$;
alter table public.conv_key_shares enable row level security;
drop policy if exists "shares read" on public.conv_key_shares;
create policy "shares read" on public.conv_key_shares for select to authenticated using (public.is_member(conversation_id));
drop policy if exists "shares add" on public.conv_key_shares;
create policy "shares add" on public.conv_key_shares for insert to authenticated
  with check (created_by = auth.uid() and public.is_member(conversation_id)
              and exists (select 1 from conversations c where c.id = conversation_id and c.share_history)
              and exists (select 1 from members m where m.conversation_id = conv_key_shares.conversation_id and m.user_id = conv_key_shares.user_id));
revoke update, delete on public.conv_key_shares from authenticated;
grant select, insert on public.conv_key_shares to authenticated;
grant all on public.conv_key_shares to service_role;


-- #####################################################################
-- rights-defaults.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - droits par défaut baissés d'un cran (01/12)
--   Épingler : admins -> tous ; Inviter : admins -> tous ; Exclure : super -> admins
-- S'applique tout de suite à tous les groupes qui n'ont pas changé ces réglages
-- (seuls les réglages modifiés à la main sont stockés dans conversations.permissions).
-- Relançable. Même liste côté appli : src/lib/permissions.ts
-- =====================================================================
create or replace function public.default_permission(action text)
returns text language sql immutable as $$
  select case action
    when 'write' then 'all' when 'mention_all' then 'all' when 'pin' then 'all'
    when 'delete_others' then 'admins' when 'invite' then 'all' when 'kick' then 'admins'
    when 'edit_info' then 'admins' when 'manage_admins' then 'super' else 'super' end;
$$;

-- Optionnel : baisser aussi les groupes où ces droits ont été réglés à la main (ou repris des anciennes options).
-- update public.conversations set permissions = permissions
--   || case when permissions->>'pin' = 'admins' then '{"pin":"all"}' when permissions->>'pin' = 'super' then '{"pin":"admins"}' else '{}' end::jsonb
--   || case when permissions->>'invite' = 'admins' then '{"invite":"all"}' when permissions->>'invite' = 'super' then '{"invite":"admins"}' else '{}' end::jsonb
--   || case when permissions->>'kick' = 'super' then '{"kick":"admins"}' when permissions->>'kick' = 'admins' then '{"kick":"all"}' else '{}' end::jsonb
-- where is_group;


-- #####################################################################
-- grants.sql
-- #####################################################################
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


-- #####################################################################
-- security.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - correctifs de sécurité (audit du 26/11). Relançable sans risque.
-- À lancer EN DERNIER, après tous les autres fichiers (et à relancer si l'un d'eux est relancé),
-- puis security2.sql (audit du 10/12).
-- Prérequis : schema.sql, permissions.sql, tools.sql, account.sql. Optionnels, pris en compte s'ils sont installés :
-- activity.sql, cleanup.sql, calendar.sql, circles.sql (tools2.sql, tool_rights.sql, reactions.sql n'ont rien à refermer ici).
-- Dernière vérification : 27/11 (outils, calendrier, cercles, droits par outil, réactions).
-- =====================================================================

-- ---------- 1. Rôles : un non-membre ne peut plus changer les rôles d'un groupe ----------
-- Avant : my_role() vaut NULL pour un non-membre, et « NULL <> 'super_admin' » sautait toute la vérification.
create or replace function public.set_member_role(conv uuid, member uuid, new_role text)
returns void language plpgsql security definer set search_path = public as $$
declare me_role text := public.my_role(conv); target text;
begin
  if me_role is null then raise exception 'Tu ne fais pas partie de ce groupe'; end if;
  if new_role not in ('super_admin', 'admin', 'member') then raise exception 'Rôle inconnu'; end if;
  if member = auth.uid() then raise exception 'Tu ne peux pas changer ton propre rôle'; end if;
  select role into target from members where conversation_id = conv and user_id = member;
  if target is null then raise exception 'Cette personne ne fait pas partie du groupe'; end if;
  if me_role <> 'super_admin' then
    if not public.can(conv, 'manage_admins') then raise exception 'Tu ne peux pas gérer les admins'; end if;
    if new_role = 'super_admin' or target = 'super_admin' then raise exception 'Réservé au super admin'; end if;
  end if;
  update members set role = new_role where conversation_id = conv and user_id = member;
end $$;

-- ---------- 2. Codes ami : 10 codes faux par heure maximum ----------
-- Avec 100 000 codes possibles, un script pouvait sinon devenir ami de tout le monde en quelques minutes.
create table if not exists public.friend_code_attempts (
  user_id uuid not null,
  at      timestamptz not null default now()
);
create index if not exists friend_code_attempts_idx on public.friend_code_attempts (user_id, at);
alter table public.friend_code_attempts enable row level security;  -- aucune policy : invisible depuis l'appli
revoke all on public.friend_code_attempts from anon, authenticated;

-- Un code inconnu ne lève plus d'erreur (elle annulerait l'enregistrement de la tentative) : la fonction renvoie vide.
create or replace function public.add_friend_by_code(code text)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare p profiles; me uuid := auth.uid();
begin
  if me is null then raise exception 'Non connecté'; end if;
  -- un essai à la fois par compte : des demandes simultanées passaient toutes sous la limite
  perform pg_advisory_xact_lock(hashtextextended('friend-code:' || me, 0));
  delete from friend_code_attempts where at < now() - interval '1 day';
  if (select count(*) from friend_code_attempts where user_id = me and at > now() - interval '1 hour') >= 10 then
    raise exception 'Trop de codes faux : réessaie dans une heure.';
  end if;
  select * into p from profiles where friend_code = trim(code) and deleted_at is null;
  if p.id is null then
    insert into friend_code_attempts (user_id) values (me);
    return null;
  end if;
  if p.id = me then raise exception 'C''est ton propre code'; end if;
  insert into friendships (user_id, friend_id) values (me, p.id), (p.id, me) on conflict do nothing;
  return p;
end $$;

-- ---------- 2 bis. Conv à deux : une seule, même si les deux amis l'ouvrent au même instant ----------
create or replace function public.get_or_create_dm(friend uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare conv uuid; me uuid := auth.uid();
begin
  if not public.is_friend(friend) then raise exception 'Pas dans tes amis'; end if;
  perform pg_advisory_xact_lock(hashtextextended('dm:' || least(me, friend) || ':' || greatest(me, friend), 0));
  select c.id into conv from conversations c
    join members a on a.conversation_id = c.id and a.user_id = me
    join members b on b.conversation_id = c.id and b.user_id = friend
   where not c.is_group order by c.created_at limit 1;
  if conv is null then
    insert into conversations (is_group, created_by) values (false, me) returning id into conv;
    insert into members (conversation_id, user_id, role) values (conv, me, 'super_admin'), (conv, friend, 'super_admin');
  else
    update members set hidden_at = null where conversation_id = conv and user_id = me;
  end if;
  return conv;
end $$;
revoke all on function public.get_or_create_dm(uuid) from public, anon;
grant execute on function public.get_or_create_dm(uuid) to authenticated;

-- ---------- 3. Outils : on ne peut plus changer le propriétaire, la conv ou les participants ----------
-- Avant : un participant pouvait, via l'API, ajouter n'importe quel compte (même pas son ami) et lire son profil.
-- L'appli ne modifie que le nom, les catégories et le compte lié.
revoke update on public.lists, public.ledgers, public.polls from authenticated;
grant update (name, categories) on public.lists to authenticated;
grant update (name) on public.ledgers to authenticated;
grant update (question) on public.polls to authenticated;
-- liste liée à un compte (activity.sql) : le lien reste modifiable, le trigger on_list_ledger vérifie l'accès au compte
do $$ begin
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
end $$;

-- ---------- 4. Message de sondage : seulement un sondage de la même conv ----------
-- Avant : on pouvait accrocher n'importe quel sondage (et donc envoyer du texte en clair) à un message.
drop policy if exists "messages insert" on public.messages;
create policy "messages insert" on public.messages for insert to authenticated
  with check (author_id = auth.uid() and public.can(conversation_id, 'write')
              and (not mention_all or public.can(conversation_id, 'mention_all'))
              and pinned_at is null and pinned_until is null and pinned_by is null
              and (poll_id is null or exists (
                select 1 from public.polls p where p.id = poll_id and p.conversation_id = messages.conversation_id)));

-- ---------- 5. Votes : réponse existante, et une seule si le sondage est à choix unique ----------
create or replace function public.check_vote()
returns trigger language plpgsql security definer set search_path = public as $$
declare p polls;
begin
  select * into p from polls where id = new.poll_id;
  if new.option < 0 or new.option >= cardinality(p.options) then raise exception 'Réponse inconnue'; end if;
  -- choix unique : le nouveau vote remplace l'ancien (deux appuis rapides ne font pas deux votes)
  if not p.multiple then
    delete from poll_votes where poll_id = new.poll_id and user_id = new.user_id and option <> new.option;
  -- plusieurs choix avec un maximum par personne (votes_per_person ; 1 = sans limite)
  elsif coalesce((to_jsonb(p)->>'votes_per_person')::int, 1) > 1 and
    (select count(*) from poll_votes where poll_id = new.poll_id and user_id = new.user_id and option <> new.option) >= (to_jsonb(p)->>'votes_per_person')::int then
    raise exception 'Tu as déjà utilisé tes % votes', to_jsonb(p)->>'votes_per_person';
  end if;
  return new;
end $$;
drop trigger if exists on_vote_check on public.poll_votes;
create trigger on_vote_check before insert on public.poll_votes
  for each row execute function public.check_vote();

-- ---------- 6. Fonctions internes : jamais appelables depuis l'appli ----------
-- (grants.sql et permissions.sql les rouvraient avec « grant execute on all functions »)
revoke execute on function public.send_due_reminders() from public, anon, authenticated;
revoke execute on function public.check_usage() from public, anon, authenticated;
revoke execute on function public.usage_now() from public, anon, authenticated;
do $$ begin
  if to_regprocedure('public.log_activity(uuid, text, uuid, text, text)') is not null then
    revoke execute on function public.log_activity(uuid, text, uuid, text, text) from public, anon, authenticated;
  end if;
  if to_regprocedure('public.log_activity_kv(uuid, text, uuid, text, text, text, text, text)') is not null then
    revoke execute on function public.log_activity_kv(uuid, text, uuid, text, text, text, text, text) from public, anon, authenticated;
  end if;
  -- cleanup.sql : sinon n'importe qui pouvait effacer les photos d'une conv dont il connaît l'id
  if to_regprocedure('public.purge_media(uuid)') is not null then
    revoke execute on function public.purge_media(uuid) from public, anon, authenticated;
  end if;
  -- stats.sql : interne (exécute un filtre SQL), seulement via app_stats()
  if to_regprocedure('public.stat_count(text, text)') is not null then
    revoke execute on function public.stat_count(text, text) from public, anon, authenticated;
  end if;
  -- santa.sql : interne (sinon n'importe qui pouvait renvoyer les mails d'un tirage)
  if to_regprocedure('public.queue_santa_mails(uuid, uuid)') is not null then
    revoke execute on function public.queue_santa_mails(uuid, uuid) from public, anon, authenticated;
  end if;
  -- circles.sql : interne (sinon n'importe qui pouvait s'ajouter à un cercle)
  if to_regprocedure('public.circle_enroll(uuid, uuid)') is not null then
    revoke execute on function public.circle_enroll(uuid, uuid) from public, anon, authenticated;
  end if;
end $$;

-- ---------- 7. « Supprimer la conversation » : heure du serveur, pas celle du téléphone ----------
-- Avec l'heure du téléphone (en retard, ou mise dans le futur exprès), la conv à deux pouvait rester
-- ou être supprimée pour de bon (cleanup.sql) alors que l'autre écrivait encore.
create or replace function public.hidden_at_now()
returns trigger language plpgsql as $$
begin
  if new.hidden_at is not null and new.hidden_at is distinct from old.hidden_at then new.hidden_at := now(); end if;
  return new;
end $$;
drop trigger if exists on_member_hidden_at on public.members;
create trigger on_member_hidden_at before update of hidden_at on public.members
  for each row execute function public.hidden_at_now();

-- La fonction « push » (clé service_role) doit pouvoir tout lire/écrire : sans ça, « permission denied »
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;


-- #####################################################################
-- push-log.sql
-- #####################################################################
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
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is null then return new; end if;
  perform net.http_post(
    url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
    body := jsonb_build_object('event', 'message', 'message_id', new.id),
    timeout_milliseconds := 15000
  );
  return new;
end $$;


-- #####################################################################
-- security2.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - correctifs de sécurité (audit du 10/12). Relançable sans risque.
-- À lancer APRÈS security.sql (lui-même lancé en dernier), et à relancer si deleted.sql,
-- schema.sql ou media.sql sont relancés.
-- Prérequis : schema.sql, e2ee.sql, push.sql, media.sql, activity.sql, deleted.sql, security.sql.
-- =====================================================================

-- ---------- 1. Messages écrits par l'appli : heure du serveur, pas de fausse « suppression » ----------
-- Avant : l'appli (ou un script avec la clé publique) choisissait created_at, deleted_at/deleted_by,
-- tool/tool_id/activity_keys. Un message daté de 2099 restait en tête de la liste pour tout le groupe,
-- un message « antidaté » se glissait dans l'historique, un faux « Message supprimé par Léa » était possible.
-- Carte de sondage (seul message en clair autorisé) : son texte est celui du sondage, pas un texte libre.
create or replace function public.messages_client_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare q text;
begin
  if new.kind is distinct from 'msg' then return new; end if;  -- activité / arrivées : écrits par le serveur
  -- jsonb_populate_record ignore les colonnes absentes (fichier SQL pas encore lancé)
  new := jsonb_populate_record(new, jsonb_build_object(
    'created_at', now(), 'deleted_at', null, 'deleted_by', null,
    'tool', null, 'tool_id', null, 'tool_name', null, 'activity_keys', null, 'tool_new', false, 'media_expired_at', null));
  if new.poll_id is not null and new.ciphertext is null then
    select question into q from polls where id = new.poll_id;
    new.content := left('📊 Sondage : ' || coalesce(q, '?'), 4000);
  end if;
  return new;
end $$;
revoke all on function public.messages_client_guard() from public, anon, authenticated;
drop trigger if exists messages_client_guard on public.messages;
create trigger messages_client_guard before insert on public.messages
  for each row execute function public.messages_client_guard();

-- ---------- 2. Supprimer un message : plus de trou avec les messages sans auteur ----------
-- Avant : « NULL = moi » vaut NULL, et « if not (NULL or false) » ne lève pas d'erreur : n'importe quel compte
-- pouvait vider un message sans auteur (« X a rejoint le groupe »…) de n'importe quelle conv, rien qu'avec son numéro.
create or replace function public.delete_message(msg bigint)
returns void language plpgsql security definer set search_path = public as $$
declare m messages; secret text;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  select * into m from messages where id = msg;
  if not found or m.deleted_at is not null then return; end if;
  if not (coalesce(m.author_id = auth.uid(), false) or coalesce(public.can(m.conversation_id, 'delete_others'), false)) then
    raise exception 'Tu ne peux supprimer que tes messages';
  end if;
  -- un message épinglé est d'abord désépinglé (sans passer par « update of pinned_at » s'il ne l'était pas : pas de notif)
  if m.pinned_at is not null then
    update messages set pinned_at = null, pinned_until = null, pinned_by = null where id = msg;
  end if;
  update messages set content = null, ciphertext = null, has_media = false, mentions = '{}', mention_all = false,
         poll_id = null, deleted_at = now(), deleted_by = auth.uid()
   where id = msg;
  delete from message_reactions where message_id = msg;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is not null then
    -- photo : fichier media/<conv>/<client_id>
    if m.has_media and m.client_id is not null then
      perform net.http_post(
        url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
        body := jsonb_build_object('event', 'purge_file', 'conv', m.conversation_id, 'file', m.client_id)
      );
    end if;
    -- notif déjà reçue par les autres : son texte est remplacé par « Message supprimé » (deleted-preview.sql)
    perform net.http_post(
      url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
      body := jsonb_build_object('event', 'deleted', 'message_id', msg)
    );
  end if;
end $$;
revoke all on function public.delete_message(bigint) from public, anon;
grant execute on function public.delete_message(bigint) to authenticated;

-- ---------- 3. Quitter une conv : seulement une conv dont on est membre ----------
-- Avant : appelable sur n'importe quelle conv (même sans compte) : promotion du plus ancien membre en super admin.
create or replace function public.leave_conversation(conv uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from members where conversation_id = conv and user_id = auth.uid()) then return; end if;
  delete from members where conversation_id = conv and user_id = auth.uid();
  if not exists (select 1 from members where conversation_id = conv) then
    delete from conversations where id = conv;
  elsif not exists (select 1 from members where conversation_id = conv and role = 'super_admin') then
    -- on promeut le plus ancien membre
    update members set role = 'super_admin'
     where (conversation_id, user_id) = (
       select conversation_id, user_id from members where conversation_id = conv
        order by joined_at limit 1);
  end if;
end $$;
revoke all on function public.leave_conversation(uuid) from public, anon;
grant execute on function public.leave_conversation(uuid) to authenticated;

-- ---------- 4. Photos de profil / de groupe : seulement les formats de l'appli ----------
-- Avant : avatar_url acceptait n'importe quelle adresse. Une image hébergée ailleurs (« https://pirate/x.png »)
-- était chargée par tous ceux qui voient le profil : leur adresse IP et l'heure partaient chez ce site (pistage).
-- Formats acceptés : emoji:<logo>:#couleur, ou une photo du bucket « avatars » de ce projet.
create or replace function public.valid_avatar(u text)
returns boolean language sql immutable as $$
  select u is null
      or u ~ '^emoji:[^:]{1,16}:#[0-9a-fA-F]{3,8}$'
      or u ~ '^https://jsxwhyhriyeizlnmiknf\.supabase\.co/storage/v1/object/public/avatars/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$'
$$;

-- Nom affiché : 40 caractères max, sans caractères de contrôle (retours à la ligne, inversion du sens du texte…)
create or replace function public.profile_guard()
returns trigger language plpgsql as $$
begin
  new.display_name := left(trim(regexp_replace(new.display_name, '[[:cntrl:]‎‏‪-‮⁦-⁩]', '', 'g')), 40);
  if new.display_name = '' then raise exception 'Nom vide'; end if;
  if not public.valid_avatar(new.avatar_url) then raise exception 'Photo de profil invalide'; end if;
  return new;
end $$;
revoke all on function public.profile_guard() from public, anon, authenticated;
drop trigger if exists profile_guard on public.profiles;
create trigger profile_guard before insert or update of display_name, avatar_url on public.profiles
  for each row execute function public.profile_guard();

create or replace function public.conv_avatar_guard()
returns trigger language plpgsql as $$
begin
  if not public.valid_avatar(new.avatar_url) then raise exception 'Photo du groupe invalide'; end if;
  if new.name is not null then new.name := left(trim(regexp_replace(new.name, '[[:cntrl:]]', '', 'g')), 40); end if;
  return new;
end $$;
revoke all on function public.conv_avatar_guard() from public, anon, authenticated;
drop trigger if exists zz_conv_avatar_guard on public.conversations;
-- nom en « z » : passe après on_group_avatar (logo par défaut d'un nouveau groupe)
create trigger zz_conv_avatar_guard before insert or update of avatar_url, name on public.conversations
  for each row execute function public.conv_avatar_guard();

-- Valeurs déjà enregistrées hors format : remplacées par un logo au hasard
alter table public.profiles disable trigger profile_guard;
update public.profiles set avatar_url = public.random_avatar() where not public.valid_avatar(avatar_url);
alter table public.profiles enable trigger profile_guard;
update public.conversations set avatar_url = case when is_group then public.random_avatar() end
 where not public.valid_avatar(avatar_url);

-- ---------- 5. Notifications : seulement vers les vrais services push ----------
-- Avant : l'adresse d'un « appareil » était libre. La fonction push envoyait alors des requêtes vers n'importe
-- quelle adresse choisie (y compris internes), et le bouton « Tester » renvoyait le début de la réponse (SSRF).
-- NOT VALID : les abonnements existants ne sont pas bloqués (la fonction push ignore ceux hors liste).
alter table public.push_subscriptions drop constraint if exists push_endpoint_check;
alter table public.push_subscriptions add constraint push_endpoint_check check (
  char_length(endpoint) <= 1000 and char_length(p256dh) <= 200 and char_length(auth) <= 100 and
  endpoint ~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/'
) not valid;

-- ---------- 6. Bucket « media » : seulement des fichiers chiffrés ----------
-- Avant : n'importe quel type de fichier (page HTML, etc.) pouvait y être déposé par un membre.
update storage.buckets set allowed_mime_types = array['application/octet-stream'] where id = 'media';

-- ---------- 7. Aucune fonction appelable sans être connecté ----------
-- Par défaut, Postgres (PUBLIC) et Supabase (anon) donnent le droit d'appeler toutes les fonctions avec la seule
-- clé publique de l'appli, sans compte. On le retire partout, en gardant les droits des comptes connectés
-- (authenticated) et de la fonction push (service_role). Les fonctions des extensions ne sont pas touchées.
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind in ('f', 'p')
       and p.proname not in ('widget_events', 'widget_lists', 'widget_check')  -- widget.sql : appelées par les widgets Android avec leur propre jeton
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    if has_function_privilege('authenticated', f, 'EXECUTE') then execute format('grant execute on function %s to authenticated', f); end if;
    if has_function_privilege('service_role', f, 'EXECUTE') then execute format('grant execute on function %s to service_role', f); end if;
    execute format('revoke execute on function %s from public, anon', f);
  end loop;
end $$;
-- Fonctions créées plus tard : pas d'accès sans compte non plus
alter default privileges in schema public revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon;
-- Même chose pour les tables : sans compte, aucun accès (les règles RLS les protégeaient déjà)
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;


-- #####################################################################
-- snap.sql
-- #####################################################################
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


-- #####################################################################
-- scheduled.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - messages programmés (appui long sur Envoyer). Relançable sans risque.
-- Prérequis : schema.sql, permissions.sql, e2ee.sql, push.sql, security2.sql, extension pg_cron activée.
--
-- Le message est CHIFFRÉ PAR LE TÉLÉPHONE au moment où on le programme (le serveur ne voit jamais le texte).
-- Chaque minute, pg_cron recopie les messages arrivés à échéance dans « messages » : ils partent donc
-- même si le téléphone est éteint ou l'appli fermée, et les notifs suivent le chemin habituel.
-- Limite : chiffré avec la clé du moment. Quelqu'un qui rejoint le groupe entre-temps ne pourra pas le lire
-- (sauf historique partagé) ; quelqu'un qui part ne le reçoit pas (il n'est plus membre).
-- =====================================================================

create table if not exists public.scheduled_messages (
  id              bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations on delete cascade,
  author_id       uuid not null default auth.uid() references public.profiles on delete cascade,
  send_at         timestamptz not null,
  client_id       uuid not null unique,
  epoch           int  not null,
  ciphertext      text not null check (length(ciphertext) <= 24000),
  mentions        uuid[] not null default '{}',
  mention_all     boolean not null default false,
  created_at      timestamptz not null default now()
);
create index if not exists scheduled_messages_due on public.scheduled_messages (send_at);

alter table public.scheduled_messages enable row level security;
drop policy if exists "scheduled read" on public.scheduled_messages;
create policy "scheduled read" on public.scheduled_messages for select to authenticated
  using (author_id = auth.uid());
drop policy if exists "scheduled add" on public.scheduled_messages;
create policy "scheduled add" on public.scheduled_messages for insert to authenticated
  with check (author_id = auth.uid() and public.can(conversation_id, 'write')
              and (not mention_all or public.can(conversation_id, 'mention_all'))
              and send_at > now() and send_at < now() + interval '1 year');
drop policy if exists "scheduled change" on public.scheduled_messages;
create policy "scheduled change" on public.scheduled_messages for update to authenticated
  using (author_id = auth.uid()) with check (author_id = auth.uid() and send_at < now() + interval '1 year');
drop policy if exists "scheduled delete" on public.scheduled_messages;
create policy "scheduled delete" on public.scheduled_messages for delete to authenticated
  using (author_id = auth.uid());
revoke all on public.scheduled_messages from anon, authenticated;
grant select, insert, delete on public.scheduled_messages to authenticated;
grant update (send_at) on public.scheduled_messages to authenticated;  -- changer l'heure ou « envoyer maintenant »
grant select, insert, update, delete on public.scheduled_messages to service_role;

-- Chaque minute : envoie ce qui est dû. L'auteur doit encore avoir un compte et le droit d'écrire.
create or replace function public.send_scheduled_messages()
returns void language plpgsql security definer set search_path = public as $$
declare r scheduled_messages;
begin
  for r in select * from scheduled_messages where send_at <= now() order by send_at, id for update skip locked loop
    begin
      -- droits vérifiés « au nom de » l'auteur (can() lit auth.uid())
      perform set_config('request.jwt.claim.sub', r.author_id::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', r.author_id, 'role', 'authenticated')::text, true);
      if exists (select 1 from auth.users where id = r.author_id) and public.can(r.conversation_id, 'write') then
        insert into messages (conversation_id, author_id, client_id, epoch, ciphertext, content, mentions, mention_all)
        values (r.conversation_id, r.author_id, r.client_id, r.epoch, r.ciphertext, null, r.mentions,
                r.mention_all and public.can(r.conversation_id, 'mention_all'))
        on conflict (client_id) do nothing;
      end if;
      delete from scheduled_messages where id = r.id;
    exception when others then
      -- un message refusé ne bloque pas les autres ; on le garde 1 jour pour pouvoir comprendre, puis ménage
      if r.send_at < now() - interval '1 day' then delete from scheduled_messages where id = r.id; end if;
    end;
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
revoke execute on function public.send_scheduled_messages() from public, anon, authenticated;

select cron.unschedule('send-scheduled') where exists (select 1 from cron.job where jobname = 'send-scheduled');
select cron.schedule('send-scheduled', '* * * * *', 'select public.send_scheduled_messages()');


-- #####################################################################
-- poll_types.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - types de réponses aux sondages
-- À lancer après tools.sql, tools2.sql, activity.sql et security.sql. Relançable.
--   choice  : choix (existant, votes dans poll_votes)
--   stars   : note de 1 à 5 étoiles
--   scale   : note de 1 à 10
--   percent : pourcentage de 0 à 100
--   number  : nombre libre
--   text    : texte libre (500 caractères max)
-- Les réponses autres que « choice » : une ligne par personne dans poll_answers
-- (texte + « plusieurs réponses possibles » : jusqu'à 20 réponses par personne, numérotées n).
-- Option « vote ensuite » (texte) : une fois les réponses clôturées, chacun vote pour les réponses données,
-- avec votes_per_person votes (poll_answer_votes), jusqu'à vote_closes_at.
-- =====================================================================

alter table public.polls add column if not exists kind text not null default 'choice';
alter table public.polls drop constraint if exists polls_kind_check;
alter table public.polls add constraint polls_kind_check
  check (kind in ('choice', 'stars', 'scale', 'percent', 'number', 'text'));
-- Un sondage sans choix n'a pas de réponses à cocher
alter table public.polls drop constraint if exists polls_options_check;
alter table public.polls add constraint polls_options_check
  check (cardinality(options) <= 31 and (kind <> 'choice' or cardinality(options) >= 2));

alter table public.polls add column if not exists vote_after boolean not null default false;
alter table public.polls add column if not exists votes_per_person smallint not null default 1;
alter table public.polls add column if not exists vote_closes_at timestamptz;
alter table public.polls drop constraint if exists polls_votes_per_person_check;
alter table public.polls add constraint polls_votes_per_person_check check (votes_per_person between 1 and 10);

create table if not exists public.poll_answers (
  poll_id    uuid not null references public.polls on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles on delete cascade,
  n          smallint not null default 0,  -- numéro de la réponse (0 si une seule réponse)
  value      numeric,
  body       text check (char_length(body) <= 500),
  updated_at timestamptz not null default now(),
  primary key (poll_id, user_id, n)
);
-- 1re version de ce fichier : clé (poll_id, user_id) sans n
alter table public.poll_answers add column if not exists n smallint not null default 0;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'poll_answers_pkey' and pg_get_constraintdef(oid) ilike '%, n)%') then
    alter table public.poll_answers drop constraint if exists poll_answers_pkey;
    alter table public.poll_answers add constraint poll_answers_pkey primary key (poll_id, user_id, n);
  end if;
end $$;

alter table public.poll_answers enable row level security;
drop policy if exists "answers read" on public.poll_answers;
create policy "answers read" on public.poll_answers for select to authenticated using (public.can_access_poll(poll_id));
drop policy if exists "answers own" on public.poll_answers;
create policy "answers own" on public.poll_answers for insert to authenticated
  with check (user_id = auth.uid() and public.can_access_poll(poll_id));
drop policy if exists "answers edit" on public.poll_answers;
create policy "answers edit" on public.poll_answers for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.can_access_poll(poll_id));
drop policy if exists "answers remove" on public.poll_answers;
create policy "answers remove" on public.poll_answers for delete to authenticated using (user_id = auth.uid());

revoke all on public.poll_answers from anon;
grant select, insert, update, delete on public.poll_answers to authenticated;
grant all on public.poll_answers to service_role;

-- Réponse valide pour le type du sondage, sondage pas clôturé
create or replace function public.check_answer()
returns trigger language plpgsql security definer set search_path = public as $$
declare p polls;
begin
  -- suppression en cascade (sondage ou compte supprimé) : toujours permise
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  select * into p from polls where id = coalesce(new.poll_id, old.poll_id);
  if tg_op = 'DELETE' and p.id is null then return old; end if;
  if p.closes_at <= now() then raise exception 'Ce sondage est clôturé'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if p.id is null or p.kind = 'choice' then raise exception 'Ce sondage se vote par choix'; end if;
  if p.kind = 'text' then
    new.value := null; new.body := trim(new.body);
    if coalesce(new.body, '') = '' then raise exception 'Réponse vide'; end if;
    if new.n not between 0 and 19 or (not p.multiple and new.n <> 0) then raise exception 'Trop de réponses'; end if;
  else
    new.body := null; new.n := 0;
    if new.value is null then raise exception 'Réponse vide'; end if;
    if p.kind <> 'number' and new.value <> round(new.value) then raise exception 'Note invalide'; end if;
    if (p.kind = 'stars' and new.value not between 1 and 5)
      or (p.kind = 'scale' and new.value not between 1 and 10)
      or (p.kind = 'percent' and new.value not between 0 and 100)
      or (p.kind = 'number' and abs(new.value) >= 1e12) then raise exception 'Note hors limites'; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.check_answer() from public, anon, authenticated;
drop trigger if exists on_answer_check on public.poll_answers;
create trigger on_answer_check before insert or update or delete on public.poll_answers
  for each row execute function public.check_answer();

-- Activité dans la conv : « a répondu « ★★★★☆ » »
create or replace function public.activity_answer()
returns trigger language plpgsql security definer set search_path = public as $$
declare p polls; v text;
begin
  if tg_op = 'UPDATE' and new.value is not distinct from old.value and new.body is not distinct from old.body then return null; end if;
  select * into p from polls where id = new.poll_id;
  if p.conversation_id is null then return null; end if;
  v := case p.kind
    when 'stars'   then repeat('★', new.value::int) || repeat('☆', 5 - new.value::int)
    when 'scale'   then new.value::int || '/10'
    when 'percent' then new.value::int || ' %'
    when 'number'  then replace(trim(to_char(new.value, 'FM999999999990.##')), '.', ',')
    else case when char_length(new.body) > 60 then left(new.body, 59) || '…' else new.body end
  end;
  v := rtrim(v, ',');
  perform log_activity(p.conversation_id, 'poll', p.id, p.question, 'a répondu « ' || v || ' »');
  return null;
end $$;
revoke all on function public.activity_answer() from public, anon, authenticated;
drop trigger if exists on_answer_activity on public.poll_answers;
create trigger on_answer_activity after insert or update on public.poll_answers
  for each row execute function public.activity_answer();

-- ---------- Vote sur les réponses (option « vote ensuite ») ----------
create table if not exists public.poll_answer_votes (
  poll_id uuid not null,
  voter   uuid not null default auth.uid() references public.profiles on delete cascade,
  author  uuid not null,
  n       smallint not null,
  primary key (poll_id, voter, author, n),
  foreign key (poll_id, author, n) references public.poll_answers (poll_id, user_id, n) on delete cascade
);
alter table public.poll_answer_votes enable row level security;
drop policy if exists "answer votes read" on public.poll_answer_votes;
create policy "answer votes read" on public.poll_answer_votes for select to authenticated using (public.can_access_poll(poll_id));
drop policy if exists "answer votes own" on public.poll_answer_votes;
create policy "answer votes own" on public.poll_answer_votes for insert to authenticated
  with check (voter = auth.uid() and public.can_access_poll(poll_id));
drop policy if exists "answer votes remove" on public.poll_answer_votes;
create policy "answer votes remove" on public.poll_answer_votes for delete to authenticated using (voter = auth.uid());
revoke all on public.poll_answer_votes from anon;
grant select, insert, delete on public.poll_answer_votes to authenticated;
grant all on public.poll_answer_votes to service_role;

-- Vote ouvert seulement : réponses clôturées, vote pas encore clôturé, pas plus de votes_per_person
create or replace function public.check_answer_vote()
returns trigger language plpgsql security definer set search_path = public as $$
declare p polls;
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;  -- cascade
  select * into p from polls where id = coalesce(new.poll_id, old.poll_id);
  if tg_op = 'DELETE' and p.id is null then return old; end if;
  if p.id is null or not p.vote_after then raise exception 'Pas de vote sur ce sondage'; end if;
  if p.closes_at is null or p.closes_at > now() then raise exception 'Le vote commence à la clôture des réponses'; end if;
  if p.vote_closes_at <= now() then raise exception 'Le vote est clôturé'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if (select count(*) from poll_answer_votes where poll_id = new.poll_id and voter = new.voter) >= p.votes_per_person then
    raise exception 'Tu as déjà utilisé tes % vote(s)', p.votes_per_person;
  end if;
  return new;
end $$;
revoke all on function public.check_answer_vote() from public, anon, authenticated;
drop trigger if exists on_answer_vote_check on public.poll_answer_votes;
create trigger on_answer_vote_check before insert or delete on public.poll_answer_votes
  for each row execute function public.check_answer_vote();

-- Activité : « a voté pour « … » »
create or replace function public.activity_answer_vote()
returns trigger language plpgsql security definer set search_path = public as $$
declare p polls; b text;
begin
  select * into p from polls where id = new.poll_id;
  if p.conversation_id is null then return null; end if;
  select body into b from poll_answers where poll_id = new.poll_id and user_id = new.author and n = new.n;
  perform log_activity(p.conversation_id, 'poll', p.id, p.question,
    'a voté pour « ' || case when char_length(b) > 60 then left(b, 59) || '…' else coalesce(b, '?') end || ' »');
  return null;
end $$;
revoke all on function public.activity_answer_vote() from public, anon, authenticated;
drop trigger if exists on_answer_vote_activity on public.poll_answer_votes;
create trigger on_answer_vote_activity after insert on public.poll_answer_votes
  for each row execute function public.activity_answer_vote();

-- Clôturer le vote maintenant (ou le rouvrir avec null)
create or replace function public.close_poll_vote(p uuid, at_ timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare pl polls;
begin
  select * into pl from polls where id = p;
  if pl.id is null or not tool_access(pl.conversation_id, pl.participants) then raise exception 'Sondage introuvable'; end if;
  if not tool_right(pl.conversation_id, 'poll') then raise exception 'Tu n''as pas le droit de clôturer ce sondage'; end if;
  update polls set vote_closes_at = at_ where id = p;
end $$;
revoke all on function public.close_poll_vote(uuid, timestamptz) from public, anon;
grant execute on function public.close_poll_vote(uuid, timestamptz) to authenticated;

-- Mises à jour en direct
do $$
declare t text;
begin
  foreach t in array array['poll_answers', 'poll_answer_votes'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;


-- #####################################################################
-- iban.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - IBAN pour se faire rembourser dans les Comptes. Relançable sans risque.
-- À lancer après tools.sql et e2ee.sql (n'importe quand ensuite, rien à relancer après).
--
-- Chiffré de bout en bout : le serveur ne voit JAMAIS un IBAN en clair.
--   bank_accounts : mon IBAN scellé pour MA clé publique (crypto_box_seal), lisible par moi seul.
--   ledger_ibans  : une copie par destinataire, scellée pour SA clé publique et signée par moi (Ed25519),
--                   seulement dans les Comptes où j'ai activé « Afficher mon IBAN ».
--                   La ligne destinataire = moi sert d'interrupteur (et à afficher le mien).
--   Un destinataire qui quitte les Comptes / la conv ne peut plus lire sa ligne (RLS).
-- Compte supprimé : tout part avec auth.users (on delete cascade).
-- =====================================================================

create table if not exists public.bank_accounts (
  user_id    uuid primary key default auth.uid() references auth.users on delete cascade,
  box        text not null check (char_length(box) between 40 and 1000),
  updated_at timestamptz not null default now()
);
alter table public.bank_accounts enable row level security;
drop policy if exists "bank own" on public.bank_accounts;
create policy "bank own" on public.bank_accounts for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- u fait-il partie de ces Comptes ? (participants, ou membre de la conv liée)
create or replace function public.ledger_has(l uuid, u uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select case when conversation_id is null then u = any(participants)
                               else exists (select 1 from members m where m.conversation_id = ledgers.conversation_id and m.user_id = u) end
                   from ledgers where id = l), false)
$$;

create table if not exists public.ledger_ibans (
  ledger_id    uuid not null references public.ledgers on delete cascade,
  owner_id     uuid not null default auth.uid() references auth.users on delete cascade,
  recipient_id uuid not null references auth.users on delete cascade,
  pk           text not null check (char_length(pk) <= 100),   -- clé publique du destinataire utilisée
  box          text not null check (char_length(box) between 40 and 1500),
  sealed_at    timestamptz not null default now(),
  primary key (ledger_id, owner_id, recipient_id)
);
create index if not exists ledger_ibans_recipient_idx on public.ledger_ibans (recipient_id, ledger_id);
alter table public.ledger_ibans enable row level security;
drop policy if exists "ibans read" on public.ledger_ibans;
create policy "ibans read" on public.ledger_ibans for select to authenticated
  using ((recipient_id = auth.uid() or owner_id = auth.uid()) and public.can_access_ledger(ledger_id));
drop policy if exists "ibans write" on public.ledger_ibans;
create policy "ibans write" on public.ledger_ibans for insert to authenticated
  with check (owner_id = auth.uid() and public.can_access_ledger(ledger_id) and public.ledger_has(ledger_id, recipient_id));
drop policy if exists "ibans update" on public.ledger_ibans;
create policy "ibans update" on public.ledger_ibans for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and public.can_access_ledger(ledger_id) and public.ledger_has(ledger_id, recipient_id));
drop policy if exists "ibans delete" on public.ledger_ibans;
create policy "ibans delete" on public.ledger_ibans for delete to authenticated using (owner_id = auth.uid());

-- droits : rien pour anon, l'utile pour authenticated, tout pour la fonction push (service_role)
revoke all on public.bank_accounts, public.ledger_ibans from anon;
grant select, insert, update, delete on public.bank_accounts, public.ledger_ibans to authenticated;
grant all on public.bank_accounts, public.ledger_ibans to service_role;
revoke execute on function public.ledger_has(uuid, uuid) from public, anon;
grant execute on function public.ledger_has(uuid, uuid) to authenticated, service_role;

-- temps réel : la liste des IBAN d'un compte se met à jour quand quelqu'un active / coupe le sien
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'ledger_ibans') then
    alter publication supabase_realtime add table public.ledger_ibans;
  end if;
end $$;


-- #####################################################################
-- deleted-preview.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - message supprimé : aperçu sur l'accueil + notification effacée. Relançable sans risque.
-- À lancer APRÈS activity.sql, snap.sql et security2.sql (à relancer si activity.sql est relancé).
--   1. my_conversations() renvoie aussi last_deleted / last_media_kind : l'accueil affiche
--      « Message supprimé » / « Photo supprimée ».
--      + members : nombre de membres (remplace l'appel séparé à conv_sizes())
--   2. delete_message() prévient la fonction push (event 'deleted') : la notif déjà affichée
--      chez les autres remplace le texte par « Message supprimé » (fonction push à redéployer).
-- =====================================================================

-- ---------- 1. Liste des convs ----------
alter table public.messages add column if not exists tool_new boolean not null default false;  -- tool-created.sql
drop function if exists public.my_conversations();
create function public.my_conversations()
returns table (
  id uuid, is_group boolean, name text, avatar_url text, other_user_id uuid,
  is_favorite boolean, notify_all boolean, notify_mentions boolean, notify_pins boolean,
  last_message_at timestamptz, last_content text, last_author text, unread int,
  last_ciphertext text, last_epoch int, last_author_id uuid, last_client_id uuid,
  show_tools text[], notify_tools text[], last_kind text,
  last_deleted boolean, last_media_kind text, members int)
language sql stable security definer set search_path = public as $$
  select c.id, c.is_group,
         case when c.is_group then c.name else op.display_name end,
         case when c.is_group then c.avatar_url else op.avatar_url end,
         op.id,
         m.is_favorite, m.notify_all, m.notify_mentions, m.notify_pins,
         c.last_message_at, lm.content, la.display_name,
         (select count(*)::int from messages x where x.conversation_id = c.id
             and x.created_at > m.last_read_at and x.author_id <> auth.uid()
             and (x.kind = 'msg' or x.tool = any(sa.v) or x.tool_new)),
         lm.ciphertext, lm.epoch, lm.author_id, lm.client_id,
         m.show_tools, m.notify_tools, lm.kind,
         lm.deleted_at is not null, lm.media_kind,
         (select count(*)::int from members y where y.conversation_id = c.id)
    from members m
    join conversations c on c.id = m.conversation_id
    join profiles me on me.id = m.user_id
    cross join lateral (select coalesce(m.show_tools, me.show_tools_default) as v) sa
    left join lateral (
      select p.* from members o join profiles p on p.id = o.user_id
       where not c.is_group and o.conversation_id = c.id and o.user_id <> auth.uid() limit 1) op on true
    left join lateral (
      select * from messages x where x.conversation_id = c.id
         and (m.hidden_at is null or x.created_at > m.hidden_at)
         and (x.kind in ('msg', 'member') or x.tool = any(sa.v) or x.tool_new)
       order by x.created_at desc limit 1) lm on true
    left join profiles la on la.id = lm.author_id
   where m.user_id = auth.uid()
     and (m.hidden_at is null or c.last_message_at > m.hidden_at)
   order by m.is_favorite desc, c.last_message_at desc;
$$;
revoke all on function public.my_conversations() from public, anon;
grant execute on function public.my_conversations() to authenticated;

-- ---------- 2. Supprimer un message (même version que security2.sql) ----------
create or replace function public.delete_message(msg bigint)
returns void language plpgsql security definer set search_path = public as $$
declare m messages; secret text;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  select * into m from messages where id = msg;
  if not found or m.deleted_at is not null then return; end if;
  if not (coalesce(m.author_id = auth.uid(), false) or coalesce(public.can(m.conversation_id, 'delete_others'), false)) then
    raise exception 'Tu ne peux supprimer que tes messages';
  end if;
  -- un message épinglé est d'abord désépinglé (sans passer par « update of pinned_at » s'il ne l'était pas : pas de notif)
  if m.pinned_at is not null then
    update messages set pinned_at = null, pinned_until = null, pinned_by = null where id = msg;
  end if;
  update messages set content = null, ciphertext = null, has_media = false, mentions = '{}', mention_all = false,
         poll_id = null, deleted_at = now(), deleted_by = auth.uid()
   where id = msg;
  delete from message_reactions where message_id = msg;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is not null then
    -- photo : fichier media/<conv>/<client_id>
    if m.has_media and m.client_id is not null then
      perform net.http_post(
        url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
        body := jsonb_build_object('event', 'purge_file', 'conv', m.conversation_id, 'file', m.client_id)
      );
    end if;
    -- notif déjà reçue par les autres : son texte est remplacé par « Message supprimé » (deleted-preview.sql)
    perform net.http_post(
      url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
      body := jsonb_build_object('event', 'deleted', 'message_id', msg)
    );
  end if;
end $$;
revoke all on function public.delete_message(bigint) from public, anon;
grant execute on function public.delete_message(bigint) to authenticated;


-- #####################################################################
-- ledger_members.sql
-- #####################################################################
-- LePtiGrp - modifier les participants de Comptes NON liés à une conversation
-- Ajout : des amis (même règle que share_tool). Retrait : seulement si le solde de la personne est à 0.
-- Le solde est recalculé ICI, côté serveur, avec la même règle que l'appli (occurrences() + balances() de LedgerPage) :
-- en centimes, payé moins sa part, une dépense récurrente comptant autant de fois qu'elle a eu lieu
-- (dates calculées à l'heure de Paris, fin de mois ramenée au dernier jour comme dans l'appli, 600 fois max).
-- Relançable. À lancer après tools.sql, tools2.sql, share.sql et iban.sql.

-- nombre de fois qu'une dépense a eu lieu jusqu'à maintenant
create or replace function public.expense_times(e public.expenses)
returns int language sql stable set search_path = public as $$
  select case when e.repeat is null then 1 else (
    select count(*)::int from generate_series(0, 599) k
    where ((e.spent_at at time zone 'Europe/Paris')
            + case e.repeat when 'week' then make_interval(days => 7 * k)
                            when 'month' then make_interval(months => k)
                            else make_interval(years => k) end) at time zone 'Europe/Paris'
          <= least(now(), coalesce(e.repeat_until, 'infinity'::timestamptz))
  ) end
$$;

-- solde d'une personne dans des Comptes, en centimes (> 0 : on lui doit, < 0 : elle doit)
-- ATTENTION : redéfini par expense_shares.sql (parts par montant / %) : relancer expense_shares.sql après ce fichier.
create or replace function public.ledger_balance(l uuid, u uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(sum(
    (case when e.paid_by = u then c else 0 end
     - coalesce((select sum(c / n + case when i <= c % n then 1 else 0 end)
                 from unnest(e.split) with ordinality s(id, i) where s.id = u), 0)
    ) * public.expense_times(e)), 0)::bigint
  from expenses e
  cross join lateral (select round(e.amount * 100)::bigint c, cardinality(e.split)::bigint n) x
  where e.ledger_id = l and public.can_access_ledger(l)
$$;
revoke all on function public.ledger_balance(uuid, uuid) from public, anon;
grant execute on function public.ledger_balance(uuid, uuid) to authenticated;
revoke all on function public.expense_times(public.expenses) from public, anon;
grant execute on function public.expense_times(public.expenses) to authenticated;

-- ajoute (amis) et retire (solde à 0) des participants ; renvoie la nouvelle liste
create or replace function public.edit_ledger_participants(ledger uuid, add uuid[], remove uuid[])
returns uuid[] language plpgsql security definer set search_path = public as $$
declare
  conv uuid; parts uuid[]; gone uuid[]; who uuid; b bigint;
begin
  select conversation_id, participants into conv, parts from ledgers where id = ledger for update;
  if parts is null or not (auth.uid() = any(parts)) then raise exception 'Introuvable ou pas d''accès'; end if;
  if conv is not null then raise exception 'Lié à une conversation : ce sont ses membres qui y ont accès'; end if;

  -- ajouts : mêmes contrôles et même notif que le partage (amis seulement, 100 max)
  if cardinality(coalesce(add, '{}')) > 0 then
    parts := public.share_tool('accounts', ledger, add);
  end if;

  -- retraits : seulement des participants dont le solde est à 0
  select coalesce(array_agg(distinct p), '{}') into gone from unnest(coalesce(remove, '{}')) p where p = any(parts);
  if cardinality(gone) = 0 then return parts; end if;
  foreach who in array gone loop
    b := public.ledger_balance(ledger, who);
    if b <> 0 then
      raise exception '% a encore un solde de % € : il faut être quitte pour être retiré',
        coalesce((select display_name from profiles where id = who), 'Cette personne'),
        replace(to_char(b / 100.0, 'FM999999990.00'), '.', ',');
    end if;
  end loop;
  parts := array(select p from unnest(parts) p where not p = any(gone));
  if cardinality(parts) = 0 then raise exception 'Il faut garder au moins une personne'; end if;
  update ledgers set participants = parts where id = ledger;
  -- IBAN partagés : les copies reçues et envoyées par les partants disparaissent
  if to_regclass('public.ledger_ibans') is not null then
    delete from ledger_ibans where ledger_id = ledger and (owner_id = any(gone) or recipient_id = any(gone));
  end if;
  return parts;
end $$;
revoke all on function public.edit_ledger_participants(uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.edit_ledger_participants(uuid, uuid[], uuid[]) to authenticated;


-- #####################################################################
-- conv-defaults.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - réglages par défaut d'une conversation (11/12)
--   « Notifs des outils » : activées pour les 5 (plus de modifs dans le chat : tool-quiet.sql).
--   « Les nouveaux voient les anciens messages » coché à la création d'un groupe.
-- Relançable. À lancer après activity.sql, calendar.sql, santa.sql et members.sql.
-- =====================================================================

-- 1. Notifs : les 5 outils (déjà le cas, on s'assure que santa/event y sont)
alter table public.profiles alter column notify_tools_default set default '{list,poll,ledger,event,santa}';

-- 2. Nouveaux groupes : historique partagé avec les nouveaux membres (les groupes existants ne changent pas)
alter table public.conversations alter column share_history set default true;


-- #####################################################################
-- media-ttl.sql
-- #####################################################################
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


-- #####################################################################
-- crashes.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - plantages remontés automatiquement par l'appli (écran « Oups », erreurs JavaScript)
-- Vus par les admins dans /admin > Plantages. Relançable sans risque.
-- Aucun contenu de message : seulement le texte de l'erreur, la page, la version et le téléphone.
-- Max 30 remontées par personne et par heure ; effacées après 30 jours (pg_cron).
-- =====================================================================
create table if not exists public.crash_reports (
  id         bigint generated always as identity primary key,
  user_id    uuid default auth.uid() references public.profiles on delete set null,
  message    text not null check (char_length(message) between 1 and 500),
  stack      text check (char_length(stack) <= 4000),
  page       text check (char_length(page) <= 200),
  version    text check (char_length(version) <= 200),
  device     text check (char_length(device) <= 300),
  source     text not null default 'js' check (source in ('boundary', 'js', 'promise', 'offline')),
  created_at timestamptz not null default now()
);
-- 'media' : vidéo que le téléphone n'arrive pas à lire / compresser (diagnostic, 12/12)
alter table public.crash_reports drop constraint if exists crash_reports_source_check;
alter table public.crash_reports add constraint crash_reports_source_check check (source in ('boundary', 'js', 'promise', 'offline', 'media'));
create index if not exists crash_reports_created on public.crash_reports (created_at desc);
alter table public.crash_reports enable row level security;
drop policy if exists "crash send" on public.crash_reports;
create policy "crash send" on public.crash_reports for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "crash admin read" on public.crash_reports;
create policy "crash admin read" on public.crash_reports for select to authenticated using (public.is_app_admin());
drop policy if exists "crash admin delete" on public.crash_reports;
create policy "crash admin delete" on public.crash_reports for delete to authenticated using (public.is_app_admin());
revoke all on public.crash_reports from anon;
grant select, insert, delete on public.crash_reports to authenticated;

-- Pas plus de 30 par heure et par personne (une boucle d'erreurs ne remplit pas la base) ; heure du serveur
create or replace function public.crash_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_at := now();
  if (select count(*) from crash_reports where user_id = new.user_id and created_at > now() - interval '1 hour') >= 30 then
    return null;  -- ignoré sans erreur
  end if;
  return new;
end $$;
revoke all on function public.crash_guard() from public, anon, authenticated;
drop trigger if exists crash_guard on public.crash_reports;
create trigger crash_guard before insert on public.crash_reports for each row execute function public.crash_guard();

-- Ménage quotidien
do $$ begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'crash-cleanup';
    perform cron.schedule('crash-cleanup', '23 4 * * *', $c$delete from public.crash_reports where created_at < now() - interval '30 days'$c$);
  end if;
end $$;


-- #####################################################################
-- ratelimit.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - limite de débit : un compte ne peut pas remplir la base en boucle (script, bug, appui bloqué).
-- Relançable sans risque. Compteur par personne, par table et par fenêtre (minute / heure / jour).
-- Les écritures faites par d'autres triggers (activité, journal…) et par le serveur (cron, fonction push) ne comptent pas.
-- Limites larges : un usage normal ne les touche jamais. À ajuster dans la liste en bas.
-- =====================================================================
create table if not exists public.rate_hits (
  user_id uuid not null,
  what    text not null,
  win     timestamptz not null,
  n       int not null default 1,
  primary key (user_id, what, win)
);
alter table public.rate_hits enable row level security;  -- aucune policy : personne ne lit ni n'écrit directement
revoke all on public.rate_hits from anon, authenticated;

-- Arguments du trigger : max, fenêtre ('minute' | 'hour' | 'day')
create or replace function public.rate_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  lim int := TG_ARGV[0]::int;
  per text := TG_ARGV[1];
  c int;
begin
  if uid is null or pg_trigger_depth() > 1 then return new; end if;
  insert into rate_hits (user_id, what, win) values (uid, TG_TABLE_NAME || ':' || per, date_trunc(per, now()))
  on conflict (user_id, what, win) do update set n = rate_hits.n + 1
  returning n into c;
  if c > lim then
    raise exception 'Trop d''actions d''un coup : attends un peu avant de recommencer.' using errcode = 'P0429';
  end if;
  return new;
end $$;
revoke all on function public.rate_limit() from public, anon, authenticated;

-- Pose (ou repose) les triggers ; une table absente (fichier pas lancé) est ignorée
do $$
declare r record;
begin
  for r in select * from (values
    ('messages', 40, 'minute'), ('messages', 3000, 'day'),
    ('message_reactions', 60, 'minute'),
    ('scheduled_messages', 30, 'hour'),
    ('conversations', 20, 'hour'),
    ('lists', 30, 'hour'), ('list_items', 300, 'hour'),
    ('ledgers', 30, 'hour'), ('expenses', 200, 'hour'),
    ('events', 30, 'hour'), ('polls', 30, 'hour'), ('poll_answers', 200, 'hour'),
    ('santas', 20, 'hour'), ('santa_guests', 60, 'day'),
    ('reminders', 100, 'hour'), ('tags', 100, 'hour'), ('conv_epochs', 200, 'hour'),
    ('feedback', 10, 'hour')
  ) as t(tbl, lim, per) loop
    if to_regclass('public.' || r.tbl) is null then continue; end if;
    execute format('drop trigger if exists %I on public.%I', 'rate_' || r.per, r.tbl);
    execute format('create trigger %I before insert on public.%I for each row execute function public.rate_limit(%L, %L)',
                   'rate_' || r.per, r.tbl, r.lim, r.per);
  end loop;
end $$;

-- Ménage : compteurs de plus de 2 jours
do $$ begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'rate-cleanup';
    perform cron.schedule('rate-cleanup', '41 4 * * *', $c$delete from public.rate_hits where win < now() - interval '2 days'$c$);
  end if;
end $$;


-- #####################################################################
-- tool-created.sql
-- #####################################################################
-- LePtiGrp - la création ET la suppression d'un outil lié à une conv s'affichent TOUJOURS dans le chat
-- À lancer après activity.sql, calendar.sql, santa.sql et share.sql (relançable sans risque).
--
-- Pense-bête, compte, événement, Père Noël secret : créé dans une conv (ou rattaché plus tard
-- avec « Partager » → conv), un message d'activité marqué tool_new est écrit. Ce message
-- s'affiche quels que soient les réglages « Chat » de la conv (les modifs suivantes, elles,
-- restent soumises au réglage). Les sondages ont déjà leur carte votable dans le chat.
-- Suppression (pense-bête, compte, sondage, événement, Père Noël) : message « 🗑 … supprimé », lui aussi
-- toujours affiché. Les notifs push suivent toujours le réglage « Notif » de l'outil (fonction push).
-- Attention : messages.id est un bigint (pas un uuid).

alter table public.messages add column if not exists tool_new boolean not null default false;

-- tool est contrôlé ailleurs (event, santa…) : on ne touche pas à la contrainte ici.
create or replace function public.activity_tool_created()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  kind_ text := case tg_table_name when 'lists' then 'list' when 'ledgers' then 'ledger'
                                   when 'events' then 'event' when 'santas' then 'santa' end;
  name_ text := coalesce(to_jsonb(new)->>'name', to_jsonb(new)->>'title');  -- name (listes, comptes) ou title
  conv uuid := new.conversation_id;
  me uuid := auth.uid();
begin
  if conv is null or me is null then return null; end if;
  if tg_op = 'UPDATE' and old.conversation_id is not null then return null; end if;
  if not exists (select 1 from members where conversation_id = conv and user_id = me) then return null; end if;
  -- Événement / Père Noël : leur trigger a déjà écrit la ligne de création (📅…, 🎅…) → on la marque
  update messages set tool_new = true
   where id = (select id from messages where conversation_id = conv and kind = 'activity'
                 and tool_id = new.id and author_id = me order by created_at desc limit 1);
  if found then return null; end if;  -- (messages.id est un bigint : pas de returning dans une variable uuid)
  perform set_config('leptigrp.activity', 'on', true);
  insert into messages (conversation_id, author_id, content, kind, tool, tool_id, tool_name, mentions, mention_all, tool_new)
  values (conv, me, case kind_
      when 'list' then '📝 Nouveau pense-bête'
      when 'ledger' then '💶 Nouveau compte'
      when 'event' then '📅 Nouvel événement'
      else '🎅 Nouveau Père Noël secret' end,
    'activity', kind_, new.id, name_, '{}', false, true);
  perform set_config('leptigrp.activity', '', true);
  update conversations set last_message_at = now() where id = conv;
  return null;
end $$;
revoke all on function public.activity_tool_created() from public, anon, authenticated;

-- « zz_ » : passe après on_event_activity / on_santa_activity (ordre alphabétique des triggers)
drop trigger if exists zz_on_tool_created on public.lists;
create trigger zz_on_tool_created after insert or update of conversation_id on public.lists
  for each row execute function public.activity_tool_created();
drop trigger if exists zz_on_tool_created on public.ledgers;
create trigger zz_on_tool_created after insert or update of conversation_id on public.ledgers
  for each row execute function public.activity_tool_created();
drop trigger if exists zz_on_tool_created on public.events;
create trigger zz_on_tool_created after insert or update of conversation_id on public.events
  for each row execute function public.activity_tool_created();
drop trigger if exists zz_on_tool_created on public.santas;
create trigger zz_on_tool_created after insert or update of conversation_id on public.santas
  for each row execute function public.activity_tool_created();

-- ---------- Suppression ----------
create or replace function public.activity_tool_deleted()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  kind_ text := case tg_table_name when 'lists' then 'list' when 'ledgers' then 'ledger' when 'polls' then 'poll'
                                   when 'events' then 'event' when 'santas' then 'santa' end;
  name_ text := coalesce(to_jsonb(old)->>'name', to_jsonb(old)->>'title', to_jsonb(old)->>'question');
  conv uuid := old.conversation_id;
  me uuid := auth.uid();
begin
  if conv is null or me is null then return null; end if;
  -- conv supprimée (cascade) ou moi plus membre : rien à écrire
  if not exists (select 1 from conversations where id = conv) then return null; end if;
  if not exists (select 1 from members where conversation_id = conv and user_id = me) then return null; end if;
  perform set_config('leptigrp.activity', 'on', true);
  insert into messages (conversation_id, author_id, content, kind, tool, tool_id, tool_name, mentions, mention_all, tool_new)
  values (conv, me, case kind_
      when 'list' then '🗑 Pense-bête supprimé'
      when 'ledger' then '🗑 Compte supprimé'
      when 'poll' then '🗑 Sondage supprimé'
      when 'event' then '🗑 Événement supprimé'
      else '🗑 Père Noël secret supprimé' end,
    'activity', kind_, old.id, name_, '{}', false, true);
  perform set_config('leptigrp.activity', '', true);
  update conversations set last_message_at = now() where id = conv;
  return null;
end $$;
revoke all on function public.activity_tool_deleted() from public, anon, authenticated;

drop trigger if exists zz_on_tool_deleted on public.lists;
create trigger zz_on_tool_deleted after delete on public.lists
  for each row execute function public.activity_tool_deleted();
drop trigger if exists zz_on_tool_deleted on public.ledgers;
create trigger zz_on_tool_deleted after delete on public.ledgers
  for each row execute function public.activity_tool_deleted();
drop trigger if exists zz_on_tool_deleted on public.polls;
create trigger zz_on_tool_deleted after delete on public.polls
  for each row execute function public.activity_tool_deleted();
drop trigger if exists zz_on_tool_deleted on public.events;
create trigger zz_on_tool_deleted after delete on public.events
  for each row execute function public.activity_tool_deleted();
drop trigger if exists zz_on_tool_deleted on public.santas;
create trigger zz_on_tool_deleted after delete on public.santas
  for each row execute function public.activity_tool_deleted();


-- #####################################################################
-- new-users.sql
-- #####################################################################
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


-- #####################################################################
-- event-notes.sql
-- #####################################################################
-- LePtiGrp - événements : champ « Notes » + message de création épinglé jusqu'au lendemain de l'événement
-- À lancer après calendar.sql, push-log.sql et tool-created.sql (relançable sans risque), puis security.sql.
--
-- Chacun ses heures (events.flex) : chaque « je viens » a une heure d'arrivée, de départ, ou les deux
-- (event_replies.from_time / to_time ; null = pas de limite de ce côté). Redéfinit activity_event_reply (activity-merge.sql).
-- Notes : texte libre (infos utiles, 2000 caractères max), modifiable par tous ceux qui voient l'événement.
-- Épinglage : le message « 📅 … » de création (tool_new) est épinglé automatiquement jusqu'à la fin du
-- lendemain du (dernier) jour de l'événement, heure de Paris. Récurrent : seulement la 1re fois.
-- Changer la date de l'événement décale la fin de l'épinglage (si le message est encore épinglé).

alter table public.events add column if not exists notes text;
alter table public.events drop constraint if exists events_notes_check;
alter table public.events add constraint events_notes_check check (char_length(notes) <= 2000);
grant update (notes) on public.events to authenticated;

-- « Chacun ses heures » : pas d'heure fixe, chacun indique de quelle heure à quelle heure il est là
alter table public.events add column if not exists flex boolean not null default false;
grant update (flex) on public.events to authenticated;
-- Heures de la réponse « je viens » (événement flex) : au moins une des deux heures
alter table public.event_replies add column if not exists from_time time;
alter table public.event_replies add column if not exists to_time time;
alter table public.event_replies drop constraint if exists event_replies_times_check;
alter table public.event_replies add constraint event_replies_times_check
  check (from_time is null or to_time is null or to_time > from_time);

-- « 19h », « 19h30 » ; « 19h–23h », « dès 19h » ou « jusqu'à 23h »
create or replace function public.fmt_hm(t time)
returns text language sql immutable as $$ select replace(to_char(t, 'FMHH24"h"MI'), 'h00', 'h') $$;
create or replace function public.fmt_span(f time, t time)
returns text language sql immutable as $$
  select case when f is null and t is null then '' when f is null then ' jusqu''à ' || fmt_hm(t) when t is null then ' dès ' || fmt_hm(f) else ' ' || fmt_hm(f) || '–' || fmt_hm(t) end
$$;

-- Activité « ✓ vient » (activity-merge.sql) + les heures ; un changement d'heures remplace la ligne
create or replace function public.activity_event_reply()
returns trigger language plpgsql security definer set search_path = public as $$
declare e events;
begin
  select * into e from events where id = coalesce(new.event_id, old.event_id);
  if e.conversation_id is null then return null; end if;
  if tg_op = 'UPDATE' and (new.going, new.from_time, new.to_time) is not distinct from (old.going, old.from_time, old.to_time) then return null; end if;
  perform log_activity_kv(e.conversation_id, 'event', e.id, e.title,
    case when tg_op = 'DELETE' then 'n''a plus répondu' when new.going then '✓ vient' || fmt_span(new.from_time, new.to_time) else '✗ ne vient pas' end,
    'reply:' || e.id,
    case when tg_op = 'INSERT' then 'aucune' else old.going::text || fmt_span(old.from_time, old.to_time) end,
    case when tg_op = 'DELETE' then 'aucune' else new.going::text || fmt_span(new.from_time, new.to_time) end);
  return null;
end $$;
revoke all on function public.activity_event_reply() from public, anon, authenticated;

-- Fin de l'épinglage : lendemain du dernier jour, minuit passé (Paris)
create or replace function public.event_pin_until(d date, e date)
returns timestamptz language sql immutable as $$
  select ((coalesce(e, d) + 2)::timestamp at time zone 'Europe/Paris')
$$;

create or replace function public.event_autopin()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  until_ timestamptz := event_pin_until(new.day, new.end_day);
  msg bigint;  -- messages.id est un bigint
begin
  if new.conversation_id is null then return null; end if;
  -- le message de création (écrit / marqué par on_event_activity puis zz_on_tool_created)
  select id into msg from messages
   where conversation_id = new.conversation_id and kind = 'activity' and tool_id = new.id and tool_new
   order by created_at limit 1;
  if msg is null then return null; end if;
  if tg_op = 'INSERT' or new.conversation_id is distinct from old.conversation_id then
    if until_ > now() then
      update messages set pinned_at = now(), pinned_until = until_, pinned_by = new.owner_id
       where id = msg and pinned_at is null;
    end if;
  elsif (new.day, new.end_day) is distinct from (old.day, old.end_day) then
    -- date changée : la fin suit, seulement si le message est encore épinglé jusqu'à une date
    update messages set pinned_until = until_
     where id = msg and pinned_at is not null and pinned_until is not null;
  end if;
  return null;
end $$;
revoke all on function public.event_autopin() from public, anon, authenticated;

-- « zzz_ » : passe après zz_on_tool_created (qui marque le message de création)
drop trigger if exists zzz_on_event_autopin on public.events;
create trigger zzz_on_event_autopin after insert or update of conversation_id, day, end_day on public.events
  for each row execute function public.event_autopin();


-- #####################################################################
-- expense_shares.sql
-- #####################################################################
-- LePtiGrp - répartition d'une dépense par montant ou par pourcentage (Comptes)
-- expenses.split_mode : null = parts égales (comme avant), 'amount' = un montant par personne, 'percent' = un % par personne
-- expenses.shares : les valeurs saisies, dans le même ordre que expenses.split (euros ou %, 2 décimales)
-- Montants : leur somme = le montant de la dépense. % : leur somme = 100 ; part = arrondi inférieur au centime,
-- les centimes restants vont aux premières personnes de split (même règle que les parts égales).
-- Même calcul dans l'appli : parts() de src/lib/ledger.ts. Relançable. À lancer après ledger_members.sql.
-- Montant négatif = remboursement / argent reçu (ex. régularisation du gaz) : payé par = qui a reçu l'argent,
-- les parts (montants) sont alors négatives aussi ; arrondi inférieur partout (floor), comme Math.floor dans l'appli.

-- montant négatif permis (tools.sql avait amount > 0), mais jamais 0
alter table public.expenses drop constraint if exists expenses_amount_check;
alter table public.expenses drop constraint if exists expenses_amount_nonzero;
alter table public.expenses add constraint expenses_amount_nonzero check (amount <> 0);

alter table public.expenses add column if not exists split_mode text;
alter table public.expenses add column if not exists shares numeric(12, 2)[];

create or replace function public.expense_shares_ok(amount numeric, split uuid[], mode text, shares numeric[])
returns boolean language sql immutable set search_path = public as $$
  select case
    when mode is null then shares is null
    when mode not in ('amount', 'percent') or shares is null or cardinality(shares) <> cardinality(split) then false
    else (select bool_and(v is not null and (case mode when 'amount' then v * sign(amount) else v end) >= 0)
            and sum(round(v * 100)) = case mode when 'amount' then round(amount * 100) else 10000 end
          from unnest(shares) v)
  end
$$;
-- appelée par la contrainte ci-dessous avec les droits de la personne connectée : sans ce droit, tout ajout de
-- dépense échoue (« permission denied for function expense_shares_ok »)
revoke all on function public.expense_shares_ok(numeric, uuid[], text, numeric[]) from public, anon;
grant execute on function public.expense_shares_ok(numeric, uuid[], text, numeric[]) to authenticated;
alter table public.expenses drop constraint if exists expenses_shares_check;
alter table public.expenses add constraint expenses_shares_check check (public.expense_shares_ok(amount, split, split_mode, shares));

-- part d'une personne dans UNE occurrence d'une dépense, en centimes
create or replace function public.expense_part(e public.expenses, u uuid)
returns bigint language sql immutable set search_path = public as $$
  with x as (select round(e.amount * 100)::bigint c, cardinality(e.split)::bigint n),
  s as (
    select s.id, s.i, case e.split_mode
        when 'amount' then round(e.shares[s.i::int] * 100)::bigint
        when 'percent' then floor(x.c * round(e.shares[s.i::int] * 100) / 10000)::bigint
        else floor(x.c::numeric / x.n)::bigint end b
    from unnest(e.split) with ordinality s(id, i), x
  ),
  r as (select (select c from x) - sum(b) rem from s)
  select coalesce(sum(s.b + case when s.i <= r.rem then 1 else 0 end), 0)::bigint from s, r where s.id = u
$$;
revoke all on function public.expense_part(public.expenses, uuid) from public, anon;
grant execute on function public.expense_part(public.expenses, uuid) to authenticated;

-- solde (redéfini, cf. ledger_members.sql) : tient compte des parts par montant / %
create or replace function public.ledger_balance(l uuid, u uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(sum(
    ((case when e.paid_by = u then round(e.amount * 100)::bigint else 0 end) - public.expense_part(e, u))
    * public.expense_times(e)), 0)::bigint
  from expenses e
  where e.ledger_id = l and public.can_access_ledger(l)
$$;
revoke all on function public.ledger_balance(uuid, uuid) from public, anon;
grant execute on function public.ledger_balance(uuid, uuid) to authenticated;

-- activité dans le chat : changer seulement la répartition compte aussi comme une modification
drop trigger if exists on_expense_activity on public.expenses;
create trigger on_expense_activity after insert or delete or update of label, amount, paid_by, split, split_mode, shares on public.expenses
  for each row execute function public.activity_expense();


-- #####################################################################
-- list_photos.sql
-- #####################################################################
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


-- #####################################################################
-- housekeeping.sql
-- #####################################################################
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


-- #####################################################################
-- cancel.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - annuler un message en cours d'envoi. Relançable sans risque.
-- À lancer après deleted-preview.sql. Fonction push à redéployer (event 'cancelled').
--
-- Cas rare : on appuie sur « Annuler » pendant que le message part, et il arrive quand même au serveur.
-- Le téléphone appelle alors cancel_message(client_id) : le message est EFFACÉ pour de bon (pas de
-- « Message supprimé »), sa photo / vidéo / son fichier aussi, et la ligne de la notif déjà reçue par
-- les autres est retirée. Seulement ses propres messages, envoyés il y a moins de 10 minutes.
-- (Un message encore dans la file du téléphone, jamais parti, est simplement retiré de la file.)
-- =====================================================================

create or replace function public.cancel_message(cid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m messages; secret text;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  select * into m from messages where client_id = cid and author_id = auth.uid() and kind = 'msg';
  if not found then return; end if;
  if m.created_at < now() - interval '10 minutes' then raise exception 'Trop tard pour annuler : supprime le message'; end if;
  delete from messages where id = m.id;   -- réactions et vus partent avec (on delete cascade)
  -- l'accueil des autres : la conv redescend à son vrai dernier message
  update conversations c set last_message_at = coalesce(
      (select max(x.created_at) from messages x where x.conversation_id = c.id), c.created_at)
   where c.id = m.conversation_id and c.last_message_at <= m.created_at;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is not null then
    if m.has_media then
      perform net.http_post(
        url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
        body := jsonb_build_object('event', 'purge_file', 'conv', m.conversation_id, 'file', m.client_id)
      );
    end if;
    -- le message n'existe plus : la fonction push reçoit tout ce qu'il lui faut
    perform net.http_post(
      url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
      body := jsonb_build_object('event', 'cancelled', 'message_id', m.id, 'conv', m.conversation_id,
                                 'actor', m.author_id, 'at', m.created_at)
    );
  end if;
end $$;
revoke all on function public.cancel_message(uuid) from public, anon;
grant execute on function public.cancel_message(uuid) to authenticated;


-- #####################################################################
-- tool-quiet.sql
-- #####################################################################
-- LePtiGrp - les modifs des outils ne s'affichent plus dans le chat (22/12)
-- À lancer après activity-merge.sql, tool-created.sql et conv-defaults.sql. Relançable.
-- Les messages d'activité restent écrits : la fonction push s'en sert pour les notifs du téléphone.
-- Mais ils ne comptent plus comme non lus et ne font plus remonter la conv ; seules la création
-- et la suppression d'un outil (tool_new) comptent encore.

alter table public.profiles alter column show_tools_default set default '{}';
update public.profiles set show_tools_default = '{}' where show_tools_default <> '{}';
update public.members set show_tools = null where show_tools is not null;

create or replace function public.touch_conversation()
returns trigger language plpgsql security definer set search_path = public as $$
begin
if new.kind = 'activity' and not new.tool_new then return new; end if;
update conversations set last_message_at = greatest(last_message_at, new.created_at) where id = new.conversation_id;
return new;
end $$;

drop trigger if exists on_message_tool_new on public.messages;
create trigger on_message_tool_new after update of tool_new on public.messages
for each row when (new.tool_new and not old.tool_new) execute function public.touch_conversation();

-- Base installée avant le 22/12 : même correction que dans activity.sql et activity-merge.sql
do $$
declare f regprocedure; s text;
begin
foreach f in array array['public.log_activity(uuid,text,uuid,text,text)', 'public.log_activity_kv(uuid,text,uuid,text,text,text,text,text)']::regprocedure[] loop
s := pg_get_functiondef(f);
if s not like '%when tool_new%' then
s := replace(s, 'created_at = now()', 'created_at = case when tool_new then created_at else now() end');
s := replace(s, 'update conversations set last_message_at = now() where id = conv;', '');
execute s;
end if;
end loop;
end $$;


-- #####################################################################
-- poll_vote_modes.sql
-- #####################################################################
-- LePtiGrp - voter par note /10 ou pourcentage : directement (choix), ou après la clôture des réponses (texte, vote_after)
-- À lancer après poll_types.sql (dont il redéfinit le contrôle et l'activité des votes). Relançable.
-- polls.vote_mode : votes (votes_per_person votes chacun) | scale (note de 1 à 10) | percent (0 à 100 %)
-- Texte : poll_answer_votes (value = la note). Choix notés : poll_choice_votes ; choix cochés : poll_votes, comme avant.

alter table public.polls add column if not exists vote_mode text not null default 'votes';
alter table public.polls drop constraint if exists polls_vote_mode_check;
alter table public.polls add constraint polls_vote_mode_check check (vote_mode in ('votes', 'scale', 'percent'));

alter table public.poll_answer_votes add column if not exists value smallint;

create table if not exists public.poll_choice_votes (
poll_id uuid not null references public.polls on delete cascade,
voter uuid not null default auth.uid() references public.profiles on delete cascade,
option smallint not null,
value smallint,
primary key (poll_id, voter, option)
);
alter table public.poll_choice_votes enable row level security;
drop policy if exists "choice votes read" on public.poll_choice_votes;
create policy "choice votes read" on public.poll_choice_votes for select to authenticated using (public.can_access_poll(poll_id));
drop policy if exists "choice votes own" on public.poll_choice_votes;
create policy "choice votes own" on public.poll_choice_votes for insert to authenticated
with check (voter = auth.uid() and public.can_access_poll(poll_id));
drop policy if exists "choice votes edit" on public.poll_choice_votes;
create policy "choice votes edit" on public.poll_choice_votes for update to authenticated
using (voter = auth.uid()) with check (voter = auth.uid() and public.can_access_poll(poll_id));
drop policy if exists "choice votes remove" on public.poll_choice_votes;
create policy "choice votes remove" on public.poll_choice_votes for delete to authenticated using (voter = auth.uid());
revoke all on public.poll_choice_votes from anon;
grant select, insert, update, delete on public.poll_choice_votes to authenticated;
grant all on public.poll_choice_votes to service_role;

-- Changer une note = mise à jour de sa ligne
drop policy if exists "answer votes edit" on public.poll_answer_votes;
create policy "answer votes edit" on public.poll_answer_votes for update to authenticated
using (voter = auth.uid()) with check (voter = auth.uid() and public.can_access_poll(poll_id));
grant update on public.poll_answer_votes to authenticated;

-- Contrôle commun aux deux tables : vote ouvert, note valide, pas plus de votes_per_person
create or replace function public.check_answer_vote()
returns trigger language plpgsql security definer set search_path = public as $$
declare p polls; used int;
begin
-- suppression en cascade, ou notes replacées par move_choice_votes
if pg_trigger_depth() > 1 then return coalesce(new, old); end if;
if tg_op = 'UPDATE' and to_jsonb(new) - 'value' is distinct from to_jsonb(old) - 'value' then
raise exception 'Seule la note peut changer';
end if;
select * into p from polls where id = coalesce(new.poll_id, old.poll_id);
if tg_op = 'DELETE' and p.id is null then return old; end if;
if tg_table_name = 'poll_choice_votes' then
-- choix : vote direct, tant que le sondage est ouvert
if p.id is null or p.kind <> 'choice' or p.vote_mode = 'votes' then raise exception 'Pas de note sur ce sondage'; end if;
if p.closes_at <= now() then raise exception 'Ce sondage est clôturé'; end if;
else
if p.id is null or not p.vote_after then raise exception 'Pas de vote sur ce sondage'; end if;
if p.closes_at is null or p.closes_at > now() then raise exception 'Le vote commence à la clôture des réponses'; end if;
if p.vote_closes_at <= now() then raise exception 'Le vote est clôturé'; end if;
end if;
if tg_op = 'DELETE' then return old; end if;
if tg_table_name = 'poll_choice_votes' then
if new.option not between 0 and cardinality(p.options) - 1 then raise exception 'Réponse inconnue'; end if;
end if;
if p.vote_mode <> 'votes' then
if new.value is null or (p.vote_mode = 'scale' and new.value not between 1 and 10)
or new.value not between 0 and 100 then raise exception 'Note hors limites'; end if;
return new;
end if;
new.value := null;
if tg_op = 'INSERT' then
select count(*) into used from poll_answer_votes where poll_id = new.poll_id and voter = new.voter;
if used >= p.votes_per_person then raise exception 'Tu as déjà utilisé tes % vote(s)', p.votes_per_person; end if;
end if;
return new;
end $$;
revoke all on function public.check_answer_vote() from public, anon, authenticated;
drop trigger if exists on_answer_vote_check on public.poll_answer_votes;
create trigger on_answer_vote_check before insert or update or delete on public.poll_answer_votes
for each row execute function public.check_answer_vote();
drop trigger if exists on_choice_vote_check on public.poll_choice_votes;
create trigger on_choice_vote_check before insert or update or delete on public.poll_choice_votes
for each row execute function public.check_answer_vote();

-- Activité : « a voté pour « … » » ; avec des notes, une seule ligne par personne (« a donné ses notes »)
create or replace function public.activity_answer_vote()
returns trigger language plpgsql security definer set search_path = public as $$
declare p polls; b text; used int;
begin
if pg_trigger_depth() > 1 and tg_table_name = 'poll_choice_votes' then return null; end if;
select * into p from polls where id = new.poll_id;
if p.conversation_id is null then return null; end if;
if p.vote_mode <> 'votes' then
execute format('select count(*) from public.%I where poll_id = $1 and voter = $2', tg_table_name) into used using new.poll_id, new.voter;
if used = 1 then perform log_activity(p.conversation_id, 'poll', p.id, p.question, 'a donné ses notes'); end if;
return null;
end if;
select body into b from poll_answers where poll_id = new.poll_id and user_id = new.author and n = new.n;
perform log_activity(p.conversation_id, 'poll', p.id, p.question,
'a voté pour « ' || case when char_length(b) > 60 then left(b, 59) || '…' else coalesce(b, '?') end || ' »');
return null;
end $$;
revoke all on function public.activity_answer_vote() from public, anon, authenticated;
drop trigger if exists on_choice_vote_activity on public.poll_choice_votes;
create trigger on_choice_vote_activity after insert on public.poll_choice_votes
for each row execute function public.activity_answer_vote();

-- Choix modifiés (edit_poll) : chaque note suit sa réponse, retrouvée par son texte ; réponse retirée = notes effacées
drop trigger if exists on_poll_options_changed on public.polls;
drop function if exists public.reset_choice_votes();
create or replace function public.move_choice_votes()
returns trigger language plpgsql security definer set search_path = public as $$
declare kept jsonb;
begin
select jsonb_agg(to_jsonb(v)) into kept from poll_choice_votes v where poll_id = new.id;
if kept is null then return null; end if;
delete from poll_choice_votes where poll_id = new.id;
insert into poll_choice_votes (poll_id, voter, option, value)
select new.id, v.voter, array_position(new.options, old.options[v.option + 1]) - 1, v.value
from jsonb_populate_recordset(null::poll_choice_votes, kept) v
where array_position(new.options, old.options[v.option + 1]) is not null
on conflict do nothing;
return null;
end $$;
revoke all on function public.move_choice_votes() from public, anon, authenticated;
create trigger on_poll_options_changed after update of options on public.polls
for each row when (old.options is distinct from new.options) execute function public.move_choice_votes();

do $$ begin
alter publication supabase_realtime add table public.poll_choice_votes;
exception when duplicate_object then null;
end $$;


-- #####################################################################
-- list_members.sql
-- #####################################################################
-- LePtiGrp - modifier les participants d'un pense-bête NON lié à une conversation
-- Ajout : des amis (même règle et même notif que share_tool). Retrait : n'importe qui, ou soi-même (quitter).
-- Ce qu'une personne retirée avait coché redevient « à prendre ».
-- Relançable. À lancer après tools.sql et share.sql.
create or replace function public.edit_list_participants(list uuid, add uuid[], remove uuid[])
returns uuid[] language plpgsql security definer set search_path = public as $$
declare
  conv uuid; parts uuid[]; gone uuid[];
begin
  select conversation_id, participants into conv, parts from lists where id = list for update;
  if parts is null or not (auth.uid() = any(parts)) then raise exception 'Introuvable ou pas d''accès'; end if;
  if conv is not null then raise exception 'Lié à une conversation : ce sont ses membres qui y ont accès'; end if;

  if cardinality(coalesce(add, '{}')) > 0 then
    parts := public.share_tool('notes', list, add);
  end if;

  select coalesce(array_agg(distinct p), '{}') into gone from unnest(coalesce(remove, '{}')) p where p = any(parts);
  if cardinality(gone) = 0 then return parts; end if;
  parts := array(select p from unnest(parts) p where not p = any(gone));
  if cardinality(parts) = 0 then raise exception 'Il faut garder au moins une personne'; end if;
  delete from list_claims c using list_items i where i.id = c.item_id and i.list_id = list and c.user_id = any(gone);
  update lists set participants = parts where id = list;
  return parts;
end $$;
revoke all on function public.edit_list_participants(uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.edit_list_participants(uuid, uuid[], uuid[]) to authenticated;


-- #####################################################################
-- widget.sql
-- #####################################################################
-- LePtiGrp - Widgets Android : événements, anniversaires et pense-bêtes choisis, avec un jeton dédié.
-- Le widget n'a ni le mot de passe, ni la session, ni les clés de chiffrement. Son jeton permet seulement de :
--   lire les événements d'une semaine et les anniversaires de mon calendrier (widget_events), lire les pense-bêtes choisis pour un widget (widget_lists),
--   y cocher ou décocher MES prises (widget_check). Rien d'autre : ni ajouter, ni modifier, ni supprimer, ni voir les autres listes.
-- Seule l'empreinte du jeton est gardée en base. À lancer après security2.sql (relançable sans risque).

create table if not exists public.widget_tokens (
  hash       bytea primary key,
  user_id    uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now()
);
-- pense-bêtes que ce téléphone a le droit de lire et de cocher (choisis dans l'appli, compte connecté)
alter table public.widget_tokens add column if not exists lists uuid[] not null default '{}';
create index if not exists widget_tokens_user_idx on public.widget_tokens (user_id);
alter table public.widget_tokens enable row level security;
revoke all on public.widget_tokens from public, anon, authenticated;

-- Relier un téléphone : renvoie le jeton (une seule fois), garde les 5 derniers de la personne
create or replace function public.widget_link()
returns text language plpgsql security definer set search_path = public as $$
declare t text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null then raise exception 'Connexion nécessaire'; end if;
  insert into widget_tokens (hash, user_id, created_at) values (sha256(convert_to(t, 'UTF8')), auth.uid(), clock_timestamp());
  delete from widget_tokens where user_id = auth.uid()
    and hash not in (select hash from widget_tokens where user_id = auth.uid() order by created_at desc limit 5);
  return t;
end $$;

-- Délier tous mes widgets
create or replace function public.widget_unlink()
returns void language sql security definer set search_path = public as $$
  delete from widget_tokens where user_id = auth.uid()
$$;

-- Événements visibles par le propriétaire du jeton entre p_from et p_from + 6 jours (récurrents : le widget calcule les dates).
-- « birthdays » : le mien et ceux des amis qui l'ont rendu visible (même règle que birthdays.sql) ; à part des événements, les anciennes versions du widget les ignorent
create or replace function public.widget_events(p_token text, p_from date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid;
begin
  select user_id into me from widget_tokens where hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'));
  if me is null then return jsonb_build_object('linked', false); end if;
  return jsonb_build_object('linked', true, 'events', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id, 'title', e.title, 'day', e.day, 'end_day', e.end_day, 'at_time', to_char(e.at_time, 'HH24:MI'),
      'repeat', e.repeat, 'repeat_until', e.repeat_until,
      'scope', case when e.is_birthday then 'birthday' when e.conversation_id is not null then 'conv' when cardinality(e.participants) > 1 then 'friends' else 'solo' end,
      'refused', exists (select 1 from event_replies r where r.event_id = e.id and r.user_id = me and not r.going)
    ) order by e.day, e.at_time nulls first)
    from events e
    where case when e.conversation_id is null then me = any(e.participants)
               else exists (select 1 from members m where m.conversation_id = e.conversation_id and m.user_id = me) end
      and e.day <= p_from + 6
      and case when e.repeat is null then coalesce(e.end_day, e.day) >= p_from
               else e.repeat_until is null or e.repeat_until + (coalesce(e.end_day, e.day) - e.day) >= p_from end
  ), '[]'::jsonb), 'birthdays', coalesce((
    select jsonb_agg(jsonb_build_object('day', b.day, 'month', b.month, 'year', b.year,
             'title', case when b.user_id = me then 'Mon anniversaire'
                           else 'Anniv ' || case when p.display_name ~* '^\s*[aeiouyàâäéèêëîïôöùûüh]' then 'd''' else 'de ' end || p.display_name end)
             order by b.month, b.day, p.display_name)
      from birthdays b join profiles p on p.id = b.user_id
     where b.user_id = me or (b.visible and exists (select 1 from friendships f where f.user_id = me and f.friend_id = b.user_id))
  ), '[]'::jsonb));
end $$;

-- Autoriser un pense-bête sur ce téléphone (appelé par l'appli, connecté) ; les 20 derniers choisis
create or replace function public.widget_allow_list(p_token text, p_list uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not can_access_list(p_list) then raise exception 'Pense-bête introuvable'; end if;
  update widget_tokens set lists = (array_remove(lists, p_list) || p_list)[greatest(1, cardinality(array_remove(lists, p_list)) - 18):]
   where hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8')) and user_id = auth.uid();
  if not found then raise exception 'Widget non relié'; end if;
end $$;

-- Pense-bêtes choisis, dans l'ordre de l'appli. « mine » = j'ai coché, « done » = pris en entier (par moi ou d'autres ; même règle que itemStatus, src/lib/tools.ts)
create or replace function public.widget_lists(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid; allowed uuid[];
begin
  select user_id, lists into me, allowed from widget_tokens where hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'));
  if me is null then return jsonb_build_object('linked', false); end if;
  return jsonb_build_object('linked', true, 'lists', coalesce((
    select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'text', i.content, 'cat', i.category,
               'qty', case when i.qty_kind = 'left' then i.level || ' %' else i.quantity end,
               'mine', c.mine, 'done', c.n > 0 and (w.want is null or w.want = 0 or c.got >= w.want or c.whole))
             order by i.category is not null, array_position(l.categories, i.category), i.category, coalesce(i.position, i.id), i.id)
        from list_items i
        cross join lateral (select case when i.qty_kind = 'left' then null
                              else substring(replace(i.quantity, ',', '.') from '^\s*([0-9]+(?:\.[0-9]+)?)')::numeric end as want) w
        cross join lateral (select count(*) as n, coalesce(sum(k.qty), 0) as got, coalesce(bool_or(k.qty is null), false) as whole,
                              coalesce(bool_or(k.user_id = me), false) as mine from list_claims k where k.item_id = i.id) c
       where i.list_id = l.id), '[]'::jsonb)))
      from lists l
     where l.id = any(allowed)
       and case when l.conversation_id is null then me = any(l.participants)
                else exists (select 1 from members m where m.conversation_id = l.conversation_id and m.user_id = me) end
  ), '[]'::jsonb));
end $$;

-- Cocher (je prends tout ce qui reste) ou décocher (je retire ma prise). false = refusé (jeton délié, liste non choisie, accès perdu, élément supprimé)
create or replace function public.widget_check(p_token text, p_item bigint, p_on boolean)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare me uuid; allowed uuid[]; l uuid;
begin
  select user_id, lists into me, allowed from widget_tokens where hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'));
  select list_id into l from list_items where id = p_item;
  if me is null or p_on is null or l is null or not (l = any(allowed)) then return false; end if;
  -- accès et activité du groupe « au nom de » la personne (tool_access() et log_activity() lisent auth.uid())
  perform set_config('request.jwt.claim.sub', me::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  if not can_access_list(l) then return false; end if;
  if p_on then insert into list_claims (item_id, user_id) values (p_item, me) on conflict do nothing;
  else delete from list_claims where item_id = p_item and user_id = me; end if;
  return true;
end $$;

revoke execute on function public.widget_link() from public, anon;
revoke execute on function public.widget_unlink() from public, anon;
revoke execute on function public.widget_allow_list(text, uuid) from public, anon;
grant execute on function public.widget_link() to authenticated;
grant execute on function public.widget_unlink() to authenticated;
grant execute on function public.widget_allow_list(text, uuid) to authenticated;
-- Seules fonctions appelables sans être connecté : le jeton (244 bits au hasard) fait office de clé
revoke execute on function public.widget_events(text, date) from public;
revoke execute on function public.widget_lists(text) from public;
revoke execute on function public.widget_check(text, bigint, boolean) from public;
grant execute on function public.widget_events(text, date) to anon, authenticated;
grant execute on function public.widget_lists(text) to anon, authenticated;
grant execute on function public.widget_check(text, bigint, boolean) to anon, authenticated;


-- #####################################################################
-- birthdays.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - anniversaires (profil), affichés dans le calendrier des amis. Relançable sans risque.
-- À lancer après schema.sql (is_friend).
--
-- Table à part (et pas une colonne de profiles) : un profil est lisible par tous les membres de mes groupes,
-- un anniversaire seulement par mes amis, et seulement si j'ai coché « Visible par mes amis ».
-- Compte supprimé : la ligne part avec auth.users (on delete cascade).
-- =====================================================================
create table if not exists public.birthdays (
  user_id    uuid primary key default auth.uid() references auth.users on delete cascade,
  day        smallint not null,
  month      smallint not null,
  year       smallint,                          -- facultative : sans elle, l'âge n'est pas affiché
  visible    boolean not null default false     -- visible par mes amis
);
-- lien vers profiles : permet de lire le nom avec l'anniversaire
alter table public.birthdays drop constraint if exists birthdays_profile_fkey;
alter table public.birthdays add constraint birthdays_profile_fkey foreign key (user_id) references public.profiles on delete cascade;
-- date qui existe vraiment (29 février accepté sans année)
alter table public.birthdays drop constraint if exists birthdays_date_check;
alter table public.birthdays add constraint birthdays_date_check check (
  month between 1 and 12 and day between 1 and 31 and (year is null or year between 1900 and 2100)
  and make_date(coalesce(year, 2000)::int, month::int, day::int) is not null);

alter table public.birthdays enable row level security;
drop policy if exists "birthday mine" on public.birthdays;
create policy "birthday mine" on public.birthdays for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "birthday friends read" on public.birthdays;
create policy "birthday friends read" on public.birthdays for select to authenticated
  using (visible and public.is_friend(user_id));

revoke all on public.birthdays from anon;
grant select, insert, update, delete on public.birthdays to authenticated;
grant all on public.birthdays to service_role;


-- #####################################################################
-- event-reminders.sql
-- #####################################################################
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


-- #####################################################################
-- notifs.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - notifications : répondre / marquer comme lu depuis la notif, réactions, nombre de non-lus.
-- Relançable sans risque. À lancer après deleted-preview.sql. Fonction push à redéployer.
-- =====================================================================

-- ---------- 1. Réaction à un message : notif à son auteur (la fonction push attend 3 s et relit la réaction) ----------
create or replace function public.notify_reaction()
returns trigger language plpgsql security definer set search_path = public as $$
declare secret text;
begin
  if tg_op = 'UPDATE' and new.emoji is not distinct from old.emoji then return new; end if;
  if exists (select 1 from messages where id = new.message_id and author_id = new.user_id) then return new; end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is null then return new; end if;
  perform net.http_post(
    url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
    body := jsonb_build_object('event', 'reaction', 'message_id', new.message_id, 'actor', new.user_id, 'emoji', new.emoji),
    timeout_milliseconds := 15000
  );
  return new;
end $$;
revoke all on function public.notify_reaction() from public, anon, authenticated;
drop trigger if exists on_reaction_push on public.message_reactions;
create trigger on_reaction_push after insert or update of emoji on public.message_reactions
  for each row execute function public.notify_reaction();

-- ---------- 2. Nombre de messages non lus par compte (pastille de l'icône), même calcul que my_conversations ----------
create or replace function public.unread_counts(uids uuid[])
returns table (user_id uuid, n int) language sql stable security definer set search_path = public as $$
  select m.user_id, count(x.id)::int
    from members m
    join profiles p on p.id = m.user_id
    left join messages x on x.conversation_id = m.conversation_id
         and x.created_at > m.last_read_at and x.author_id <> m.user_id
         and (m.hidden_at is null or x.created_at > m.hidden_at)
         and (x.kind = 'msg' or x.tool = any(coalesce(m.show_tools, p.show_tools_default)) or x.tool_new)
   where m.user_id = any(uids)
   group by m.user_id;
$$;
revoke all on function public.unread_counts(uuid[]) from public, anon, authenticated;
grant execute on function public.unread_counts(uuid[]) to service_role;

-- ---------- 3. Lu depuis la notif (jamais en arrière) ----------
create or replace function public.notif_read(uid uuid, conv uuid, upto timestamptz)
returns void language sql security definer set search_path = public as $$
  update members set last_read_at = upto where user_id = uid and conversation_id = conv and last_read_at < upto;
$$;
revoke all on function public.notif_read(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.notif_read(uuid, uuid, timestamptz) to service_role;

-- ---------- 4. Réponse écrite dans la notif : message déjà chiffré et signé par le téléphone ----------
-- Appelée par la fonction push seulement, après vérification du ticket de la notif (qui répond, dans quelle conv).
-- 'ok' : enregistré (ou déjà là) · 'epoch' : la clé de la conv a changé, l'appli doit l'envoyer · 'denied' : pas le droit
create or replace function public.notif_reply(uid uuid, conv uuid, ep int, cid uuid, ct text, upto timestamptz)
returns text language plpgsql security definer set search_path = public as $$
declare last conv_epochs;
begin
  if exists (select 1 from messages where client_id = cid) then
    return case when exists (select 1 from messages where client_id = cid and author_id = uid and conversation_id = conv) then 'ok' else 'denied' end;
  end if;
  -- droits et limite de débit vérifiés « au nom de » la personne (can() et rate_limit() lisent auth.uid())
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  if not exists (select 1 from auth.users where id = uid)
     or not exists (select 1 from members where conversation_id = conv and user_id = uid)
     or not coalesce(public.can(conv, 'write'), false) then return 'denied'; end if;
  -- même règle que l'appli (sendEpoch) : dernière clé de la conv, scellée exactement pour les membres actuels
  select * into last from conv_epochs where conversation_id = conv order by epoch desc limit 1;
  if last.epoch is distinct from ep then return 'epoch'; end if;
  if exists (
    select 1 from (
      select m.user_id::text as u, k.box_pk from members m
        join lateral (select box_pk from user_keys where user_id = m.user_id order by created_at desc limit 1) k on true
       where m.conversation_id = conv) w
    full join jsonb_each(last.keys) e on e.key = w.u
    where w.u is null or e.key is null or e.value->>'pk' is distinct from w.box_pk
  ) then return 'epoch'; end if;
  insert into messages (conversation_id, author_id, client_id, epoch, ciphertext, content, mentions, mention_all)
  values (conv, uid, cid, ep, ct, null, '{}', false)
  on conflict (client_id) do nothing;
  perform public.notif_read(uid, conv, upto);
  return 'ok';
end $$;
revoke all on function public.notif_reply(uuid, uuid, int, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.notif_reply(uuid, uuid, int, uuid, text, timestamptz) to service_role;


-- #####################################################################
-- event-birthday.sql
-- #####################################################################
-- LePtiGrp - événement annuel marqué « Anniversaire » (prend la couleur des anniversaires dans le calendrier).
-- À lancer après calendar.sql (relançable sans risque).
alter table public.events add column if not exists is_birthday boolean not null default false;
grant update (is_birthday) on public.events to authenticated;


-- #####################################################################
-- announcements.sql
-- #####################################################################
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


-- #####################################################################
-- tool-dm.sql
-- #####################################################################
-- LePtiGrp - outil partagé « avec des amis » : sa carte arrive dans le chat à deux avec CHAQUE invité (29/12)
-- À lancer après share.sql, tool-created.sql, tool-quiet.sql, event-notes.sql et security.sql. Relançable.
--
-- Pense-bête, compte, sondage, événement, Père Noël secret : à la création avec des amis, ou quand on ajoute
-- quelqu'un plus tard, un message est écrit dans la conv à deux entre celui qui invite et chaque nouvel invité
-- (conv créée si besoin). C'est ce message qui déclenche la notif : une par personne, selon ses réglages.
-- Remplace les notifs « invite » (calendar.sql) et « shared » (share.sql), pour ne pas en envoyer deux.
drop trigger if exists on_event_invite on public.events;
drop function if exists public.notify_event_invite();

create or replace function public.tool_dm_cards()
returns trigger language plpgsql security definer set search_path = public as $$
declare
me uuid := auth.uid();
r jsonb := to_jsonb(new);
kind_ text := tg_argv[0];
name_ text := coalesce(r->>'name', r->>'title', r->>'question');
before_ uuid[] := '{}';
line text;
until_ timestamptz;
u uuid;
conv uuid;
begin
if me is null or new.conversation_id is not null then return null; end if;
if tg_op = 'UPDATE' then before_ := old.participants; end if;
if kind_ = 'event' then
line := '📅 ' || fmt_days((r->>'day')::date, (r->>'at_time')::time, (r->>'end_day')::date)
|| coalesce(' · ' || nullif(r->>'place', ''), '') || fmt_repeat(r->>'repeat', (r->>'repeat_until')::date);
until_ := event_pin_until((r->>'day')::date, (r->>'end_day')::date);
if until_ <= now() then until_ := null; end if;
else
line := case kind_ when 'list' then '📝 Nouveau pense-bête' when 'ledger' then '💶 Nouveau compte'
when 'santa' then '🎅 Nouveau Père Noël secret' else '📊 Sondage : ' || name_ end;
end if;
-- toujours dans le même ordre : deux invitations croisées au même instant ne se bloquent pas
for u in select distinct p from unnest(new.participants) p where p <> me and not p = any(before_) order by p loop
if not is_friend(u) then continue; end if;
conv := get_or_create_dm(u);
-- conv créée à l'instant : lue « maintenant » par défaut, la carte n'y compterait pas comme non lue
update members set last_read_at = now() - interval '1 second' where conversation_id = conv and user_id = u and last_read_at = now();
if kind_ = 'poll' then
insert into messages (conversation_id, author_id, content, poll_id) values (conv, me, line, new.id);
else
perform set_config('leptigrp.activity', 'on', true);
insert into messages (conversation_id, author_id, content, kind, tool, tool_id, tool_name, mentions, mention_all, tool_new, pinned_at, pinned_until, pinned_by)
values (conv, me, line, 'activity', kind_, new.id, name_, '{}', false, true,
case when until_ is not null then now() end, until_, case when until_ is not null then me end);
perform set_config('leptigrp.activity', '', true);
end if;
end loop;
return null;
end $$;
revoke all on function public.tool_dm_cards() from public, anon, authenticated;

-- Suppression : « 🗑 … supprimé » dans mes convs à deux qui ont la carte ; celles des autres changent sur place.
-- Avant la suppression : la carte d'un sondage part avec lui.
create or replace function public.tool_dm_deleted()
returns trigger language plpgsql security definer set search_path = public as $$
declare
me uuid := auth.uid();
kind_ text := tg_argv[0];
name_ text := coalesce(to_jsonb(old)->>'name', to_jsonb(old)->>'title', to_jsonb(old)->>'question');
line text := case kind_ when 'list' then '🗑 Pense-bête supprimé' when 'ledger' then '🗑 Compte supprimé'
when 'poll' then '🗑 Sondage supprimé' when 'event' then '🗑 Événement supprimé' else '🗑 Père Noël secret supprimé' end;
c uuid;
begin
if old.conversation_id is not null or cardinality(old.participants) < 2 then return old; end if;
if me is null or coalesce(current_setting('leptigrp.account', true), '') = 'on' then return old; end if;
for c in select distinct m.conversation_id from messages m join members x on x.conversation_id = m.conversation_id and x.user_id = me
where m.deleted_at is null and case when kind_ = 'poll' then m.poll_id = old.id else m.tool_id = old.id and m.tool_new end loop
perform set_config('leptigrp.activity', 'on', true);
insert into messages (conversation_id, author_id, content, kind, tool, tool_id, tool_name, mentions, mention_all, tool_new)
values (c, me, line, 'activity', kind_, old.id, name_, '{}', false, true);
perform set_config('leptigrp.activity', '', true);
end loop;
if kind_ <> 'poll' then
update messages m set content = line, pinned_at = null, pinned_until = null, pinned_by = null
where m.tool_id = old.id and m.tool_new and m.deleted_at is null
and not exists (select 1 from members x where x.conversation_id = m.conversation_id and x.user_id = me);
end if;
return old;
end $$;
revoke all on function public.tool_dm_deleted() from public, anon, authenticated;

create index if not exists messages_tool_idx on public.messages (tool_id) where tool_id is not null;
create index if not exists messages_poll_idx on public.messages (poll_id) where poll_id is not null;

do $$
declare t text[];
begin
foreach t slice 1 in array array[['lists', 'list'], ['ledgers', 'ledger'], ['polls', 'poll'], ['events', 'event'], ['santas', 'santa']] loop
execute format('drop trigger if exists zz_on_tool_dm on public.%I', t[1]);
execute format('create trigger zz_on_tool_dm after insert or update of participants on public.%I for each row execute function public.tool_dm_cards(%L)', t[1], t[2]);
execute format('drop trigger if exists on_tool_dm_deleted on public.%I', t[1]);
execute format('create trigger on_tool_dm_deleted before delete on public.%I for each row execute function public.tool_dm_deleted(%L)', t[1], t[2]);
end loop;
end $$;

-- Date de l'événement changée : la fin de l'épinglage suit (comme event_autopin pour une conv)
create or replace function public.event_dm_pin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
if new.conversation_id is null and (new.day, new.end_day) is distinct from (old.day, old.end_day) then
update messages set pinned_until = event_pin_until(new.day, new.end_day)
where tool_id = new.id and tool_new and pinned_at is not null and pinned_until is not null;
end if;
return null;
end $$;
revoke all on function public.event_dm_pin() from public, anon, authenticated;
drop trigger if exists on_event_dm_pin on public.events;
create trigger on_event_dm_pin after update of day, end_day on public.events
for each row execute function public.event_dm_pin();

-- Noms des autres invités : déjà visibles pour les pense-bêtes, comptes et sondages partagés ; pareil pour
-- les événements et Pères Noël (sinon « qui vient » oubliait les invités qui ne sont pas mes amis)
create or replace function public.shares_tool(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
select exists (select 1 from lists where conversation_id is null and auth.uid() = any(participants) and other = any(participants))
or exists (select 1 from ledgers where conversation_id is null and auth.uid() = any(participants) and other = any(participants))
or exists (select 1 from polls where conversation_id is null and auth.uid() = any(participants) and other = any(participants))
or exists (select 1 from events where conversation_id is null and auth.uid() = any(participants) and other = any(participants))
or exists (select 1 from santas where conversation_id is null and auth.uid() = any(participants) and other = any(participants))
$$;


-- #####################################################################
-- security.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - correctifs de sécurité (audit du 26/11). Relançable sans risque.
-- À lancer EN DERNIER, après tous les autres fichiers (et à relancer si l'un d'eux est relancé),
-- puis security2.sql (audit du 10/12).
-- Prérequis : schema.sql, permissions.sql, tools.sql, account.sql. Optionnels, pris en compte s'ils sont installés :
-- activity.sql, cleanup.sql, calendar.sql, circles.sql (tools2.sql, tool_rights.sql, reactions.sql n'ont rien à refermer ici).
-- Dernière vérification : 27/11 (outils, calendrier, cercles, droits par outil, réactions).
-- =====================================================================

-- ---------- 1. Rôles : un non-membre ne peut plus changer les rôles d'un groupe ----------
-- Avant : my_role() vaut NULL pour un non-membre, et « NULL <> 'super_admin' » sautait toute la vérification.
create or replace function public.set_member_role(conv uuid, member uuid, new_role text)
returns void language plpgsql security definer set search_path = public as $$
declare me_role text := public.my_role(conv); target text;
begin
  if me_role is null then raise exception 'Tu ne fais pas partie de ce groupe'; end if;
  if new_role not in ('super_admin', 'admin', 'member') then raise exception 'Rôle inconnu'; end if;
  if member = auth.uid() then raise exception 'Tu ne peux pas changer ton propre rôle'; end if;
  select role into target from members where conversation_id = conv and user_id = member;
  if target is null then raise exception 'Cette personne ne fait pas partie du groupe'; end if;
  if me_role <> 'super_admin' then
    if not public.can(conv, 'manage_admins') then raise exception 'Tu ne peux pas gérer les admins'; end if;
    if new_role = 'super_admin' or target = 'super_admin' then raise exception 'Réservé au super admin'; end if;
  end if;
  update members set role = new_role where conversation_id = conv and user_id = member;
end $$;

-- ---------- 2. Codes ami : 10 codes faux par heure maximum ----------
-- Avec 100 000 codes possibles, un script pouvait sinon devenir ami de tout le monde en quelques minutes.
create table if not exists public.friend_code_attempts (
  user_id uuid not null,
  at      timestamptz not null default now()
);
create index if not exists friend_code_attempts_idx on public.friend_code_attempts (user_id, at);
alter table public.friend_code_attempts enable row level security;  -- aucune policy : invisible depuis l'appli
revoke all on public.friend_code_attempts from anon, authenticated;

-- Un code inconnu ne lève plus d'erreur (elle annulerait l'enregistrement de la tentative) : la fonction renvoie vide.
create or replace function public.add_friend_by_code(code text)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare p profiles; me uuid := auth.uid();
begin
  if me is null then raise exception 'Non connecté'; end if;
  -- un essai à la fois par compte : des demandes simultanées passaient toutes sous la limite
  perform pg_advisory_xact_lock(hashtextextended('friend-code:' || me, 0));
  delete from friend_code_attempts where at < now() - interval '1 day';
  if (select count(*) from friend_code_attempts where user_id = me and at > now() - interval '1 hour') >= 10 then
    raise exception 'Trop de codes faux : réessaie dans une heure.';
  end if;
  select * into p from profiles where friend_code = trim(code) and deleted_at is null;
  if p.id is null then
    insert into friend_code_attempts (user_id) values (me);
    return null;
  end if;
  if p.id = me then raise exception 'C''est ton propre code'; end if;
  insert into friendships (user_id, friend_id) values (me, p.id), (p.id, me) on conflict do nothing;
  return p;
end $$;

-- ---------- 2 bis. Conv à deux : une seule, même si les deux amis l'ouvrent au même instant ----------
create or replace function public.get_or_create_dm(friend uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare conv uuid; me uuid := auth.uid();
begin
  if not public.is_friend(friend) then raise exception 'Pas dans tes amis'; end if;
  perform pg_advisory_xact_lock(hashtextextended('dm:' || least(me, friend) || ':' || greatest(me, friend), 0));
  select c.id into conv from conversations c
    join members a on a.conversation_id = c.id and a.user_id = me
    join members b on b.conversation_id = c.id and b.user_id = friend
   where not c.is_group order by c.created_at limit 1;
  if conv is null then
    insert into conversations (is_group, created_by) values (false, me) returning id into conv;
    insert into members (conversation_id, user_id, role) values (conv, me, 'super_admin'), (conv, friend, 'super_admin');
  else
    update members set hidden_at = null where conversation_id = conv and user_id = me;
  end if;
  return conv;
end $$;
revoke all on function public.get_or_create_dm(uuid) from public, anon;
grant execute on function public.get_or_create_dm(uuid) to authenticated;

-- ---------- 3. Outils : on ne peut plus changer le propriétaire, la conv ou les participants ----------
-- Avant : un participant pouvait, via l'API, ajouter n'importe quel compte (même pas son ami) et lire son profil.
-- L'appli ne modifie que le nom, les catégories et le compte lié.
revoke update on public.lists, public.ledgers, public.polls from authenticated;
grant update (name, categories) on public.lists to authenticated;
grant update (name) on public.ledgers to authenticated;
grant update (question) on public.polls to authenticated;
-- liste liée à un compte (activity.sql) : le lien reste modifiable, le trigger on_list_ledger vérifie l'accès au compte
do $$ begin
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
end $$;

-- ---------- 4. Message de sondage : seulement un sondage de la même conv ----------
-- Avant : on pouvait accrocher n'importe quel sondage (et donc envoyer du texte en clair) à un message.
drop policy if exists "messages insert" on public.messages;
create policy "messages insert" on public.messages for insert to authenticated
  with check (author_id = auth.uid() and public.can(conversation_id, 'write')
              and (not mention_all or public.can(conversation_id, 'mention_all'))
              and pinned_at is null and pinned_until is null and pinned_by is null
              and (poll_id is null or exists (
                select 1 from public.polls p where p.id = poll_id and p.conversation_id = messages.conversation_id)));

-- ---------- 5. Votes : réponse existante, et une seule si le sondage est à choix unique ----------
create or replace function public.check_vote()
returns trigger language plpgsql security definer set search_path = public as $$
declare p polls;
begin
  select * into p from polls where id = new.poll_id;
  if new.option < 0 or new.option >= cardinality(p.options) then raise exception 'Réponse inconnue'; end if;
  -- choix unique : le nouveau vote remplace l'ancien (deux appuis rapides ne font pas deux votes)
  if not p.multiple then
    delete from poll_votes where poll_id = new.poll_id and user_id = new.user_id and option <> new.option;
  -- plusieurs choix avec un maximum par personne (votes_per_person ; 1 = sans limite)
  elsif coalesce((to_jsonb(p)->>'votes_per_person')::int, 1) > 1 and
    (select count(*) from poll_votes where poll_id = new.poll_id and user_id = new.user_id and option <> new.option) >= (to_jsonb(p)->>'votes_per_person')::int then
    raise exception 'Tu as déjà utilisé tes % votes', to_jsonb(p)->>'votes_per_person';
  end if;
  return new;
end $$;
drop trigger if exists on_vote_check on public.poll_votes;
create trigger on_vote_check before insert on public.poll_votes
  for each row execute function public.check_vote();

-- ---------- 6. Fonctions internes : jamais appelables depuis l'appli ----------
-- (grants.sql et permissions.sql les rouvraient avec « grant execute on all functions »)
revoke execute on function public.send_due_reminders() from public, anon, authenticated;
revoke execute on function public.check_usage() from public, anon, authenticated;
revoke execute on function public.usage_now() from public, anon, authenticated;
do $$ begin
  if to_regprocedure('public.log_activity(uuid, text, uuid, text, text)') is not null then
    revoke execute on function public.log_activity(uuid, text, uuid, text, text) from public, anon, authenticated;
  end if;
  if to_regprocedure('public.log_activity_kv(uuid, text, uuid, text, text, text, text, text)') is not null then
    revoke execute on function public.log_activity_kv(uuid, text, uuid, text, text, text, text, text) from public, anon, authenticated;
  end if;
  -- cleanup.sql : sinon n'importe qui pouvait effacer les photos d'une conv dont il connaît l'id
  if to_regprocedure('public.purge_media(uuid)') is not null then
    revoke execute on function public.purge_media(uuid) from public, anon, authenticated;
  end if;
  -- stats.sql : interne (exécute un filtre SQL), seulement via app_stats()
  if to_regprocedure('public.stat_count(text, text)') is not null then
    revoke execute on function public.stat_count(text, text) from public, anon, authenticated;
  end if;
  -- santa.sql : interne (sinon n'importe qui pouvait renvoyer les mails d'un tirage)
  if to_regprocedure('public.queue_santa_mails(uuid, uuid)') is not null then
    revoke execute on function public.queue_santa_mails(uuid, uuid) from public, anon, authenticated;
  end if;
  -- circles.sql : interne (sinon n'importe qui pouvait s'ajouter à un cercle)
  if to_regprocedure('public.circle_enroll(uuid, uuid)') is not null then
    revoke execute on function public.circle_enroll(uuid, uuid) from public, anon, authenticated;
  end if;
end $$;

-- ---------- 7. « Supprimer la conversation » : heure du serveur, pas celle du téléphone ----------
-- Avec l'heure du téléphone (en retard, ou mise dans le futur exprès), la conv à deux pouvait rester
-- ou être supprimée pour de bon (cleanup.sql) alors que l'autre écrivait encore.
create or replace function public.hidden_at_now()
returns trigger language plpgsql as $$
begin
  if new.hidden_at is not null and new.hidden_at is distinct from old.hidden_at then new.hidden_at := now(); end if;
  return new;
end $$;
drop trigger if exists on_member_hidden_at on public.members;
create trigger on_member_hidden_at before update of hidden_at on public.members
  for each row execute function public.hidden_at_now();

-- La fonction « push » (clé service_role) doit pouvoir tout lire/écrire : sans ça, « permission denied »
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;


-- #####################################################################
-- security2.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - correctifs de sécurité (audit du 10/12). Relançable sans risque.
-- À lancer APRÈS security.sql (lui-même lancé en dernier), et à relancer si deleted.sql,
-- schema.sql ou media.sql sont relancés.
-- Prérequis : schema.sql, e2ee.sql, push.sql, media.sql, activity.sql, deleted.sql, security.sql.
-- =====================================================================

-- ---------- 1. Messages écrits par l'appli : heure du serveur, pas de fausse « suppression » ----------
-- Avant : l'appli (ou un script avec la clé publique) choisissait created_at, deleted_at/deleted_by,
-- tool/tool_id/activity_keys. Un message daté de 2099 restait en tête de la liste pour tout le groupe,
-- un message « antidaté » se glissait dans l'historique, un faux « Message supprimé par Léa » était possible.
-- Carte de sondage (seul message en clair autorisé) : son texte est celui du sondage, pas un texte libre.
create or replace function public.messages_client_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare q text;
begin
  if new.kind is distinct from 'msg' then return new; end if;  -- activité / arrivées : écrits par le serveur
  -- jsonb_populate_record ignore les colonnes absentes (fichier SQL pas encore lancé)
  new := jsonb_populate_record(new, jsonb_build_object(
    'created_at', now(), 'deleted_at', null, 'deleted_by', null,
    'tool', null, 'tool_id', null, 'tool_name', null, 'activity_keys', null, 'tool_new', false, 'media_expired_at', null));
  if new.poll_id is not null and new.ciphertext is null then
    select question into q from polls where id = new.poll_id;
    new.content := left('📊 Sondage : ' || coalesce(q, '?'), 4000);
  end if;
  return new;
end $$;
revoke all on function public.messages_client_guard() from public, anon, authenticated;
drop trigger if exists messages_client_guard on public.messages;
create trigger messages_client_guard before insert on public.messages
  for each row execute function public.messages_client_guard();

-- ---------- 2. Supprimer un message : plus de trou avec les messages sans auteur ----------
-- Avant : « NULL = moi » vaut NULL, et « if not (NULL or false) » ne lève pas d'erreur : n'importe quel compte
-- pouvait vider un message sans auteur (« X a rejoint le groupe »…) de n'importe quelle conv, rien qu'avec son numéro.
create or replace function public.delete_message(msg bigint)
returns void language plpgsql security definer set search_path = public as $$
declare m messages; secret text;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  select * into m from messages where id = msg;
  if not found or m.deleted_at is not null then return; end if;
  if not (coalesce(m.author_id = auth.uid(), false) or coalesce(public.can(m.conversation_id, 'delete_others'), false)) then
    raise exception 'Tu ne peux supprimer que tes messages';
  end if;
  -- un message épinglé est d'abord désépinglé (sans passer par « update of pinned_at » s'il ne l'était pas : pas de notif)
  if m.pinned_at is not null then
    update messages set pinned_at = null, pinned_until = null, pinned_by = null where id = msg;
  end if;
  update messages set content = null, ciphertext = null, has_media = false, mentions = '{}', mention_all = false,
         poll_id = null, deleted_at = now(), deleted_by = auth.uid()
   where id = msg;
  delete from message_reactions where message_id = msg;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is not null then
    -- photo : fichier media/<conv>/<client_id>
    if m.has_media and m.client_id is not null then
      perform net.http_post(
        url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
        body := jsonb_build_object('event', 'purge_file', 'conv', m.conversation_id, 'file', m.client_id)
      );
    end if;
    -- notif déjà reçue par les autres : son texte est remplacé par « Message supprimé » (deleted-preview.sql)
    perform net.http_post(
      url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
      body := jsonb_build_object('event', 'deleted', 'message_id', msg)
    );
  end if;
end $$;
revoke all on function public.delete_message(bigint) from public, anon;
grant execute on function public.delete_message(bigint) to authenticated;

-- ---------- 3. Quitter une conv : seulement une conv dont on est membre ----------
-- Avant : appelable sur n'importe quelle conv (même sans compte) : promotion du plus ancien membre en super admin.
create or replace function public.leave_conversation(conv uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from members where conversation_id = conv and user_id = auth.uid()) then return; end if;
  delete from members where conversation_id = conv and user_id = auth.uid();
  if not exists (select 1 from members where conversation_id = conv) then
    delete from conversations where id = conv;
  elsif not exists (select 1 from members where conversation_id = conv and role = 'super_admin') then
    -- on promeut le plus ancien membre
    update members set role = 'super_admin'
     where (conversation_id, user_id) = (
       select conversation_id, user_id from members where conversation_id = conv
        order by joined_at limit 1);
  end if;
end $$;
revoke all on function public.leave_conversation(uuid) from public, anon;
grant execute on function public.leave_conversation(uuid) to authenticated;

-- ---------- 4. Photos de profil / de groupe : seulement les formats de l'appli ----------
-- Avant : avatar_url acceptait n'importe quelle adresse. Une image hébergée ailleurs (« https://pirate/x.png »)
-- était chargée par tous ceux qui voient le profil : leur adresse IP et l'heure partaient chez ce site (pistage).
-- Formats acceptés : emoji:<logo>:#couleur, ou une photo du bucket « avatars » de ce projet.
create or replace function public.valid_avatar(u text)
returns boolean language sql immutable as $$
  select u is null
      or u ~ '^emoji:[^:]{1,16}:#[0-9a-fA-F]{3,8}$'
      or u ~ '^https://jsxwhyhriyeizlnmiknf\.supabase\.co/storage/v1/object/public/avatars/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$'
$$;

-- Nom affiché : 40 caractères max, sans caractères de contrôle (retours à la ligne, inversion du sens du texte…)
create or replace function public.profile_guard()
returns trigger language plpgsql as $$
begin
  new.display_name := left(trim(regexp_replace(new.display_name, '[[:cntrl:]‎‏‪-‮⁦-⁩]', '', 'g')), 40);
  if new.display_name = '' then raise exception 'Nom vide'; end if;
  if not public.valid_avatar(new.avatar_url) then raise exception 'Photo de profil invalide'; end if;
  return new;
end $$;
revoke all on function public.profile_guard() from public, anon, authenticated;
drop trigger if exists profile_guard on public.profiles;
create trigger profile_guard before insert or update of display_name, avatar_url on public.profiles
  for each row execute function public.profile_guard();

create or replace function public.conv_avatar_guard()
returns trigger language plpgsql as $$
begin
  if not public.valid_avatar(new.avatar_url) then raise exception 'Photo du groupe invalide'; end if;
  if new.name is not null then new.name := left(trim(regexp_replace(new.name, '[[:cntrl:]]', '', 'g')), 40); end if;
  return new;
end $$;
revoke all on function public.conv_avatar_guard() from public, anon, authenticated;
drop trigger if exists zz_conv_avatar_guard on public.conversations;
-- nom en « z » : passe après on_group_avatar (logo par défaut d'un nouveau groupe)
create trigger zz_conv_avatar_guard before insert or update of avatar_url, name on public.conversations
  for each row execute function public.conv_avatar_guard();

-- Valeurs déjà enregistrées hors format : remplacées par un logo au hasard
alter table public.profiles disable trigger profile_guard;
update public.profiles set avatar_url = public.random_avatar() where not public.valid_avatar(avatar_url);
alter table public.profiles enable trigger profile_guard;
update public.conversations set avatar_url = case when is_group then public.random_avatar() end
 where not public.valid_avatar(avatar_url);

-- ---------- 5. Notifications : seulement vers les vrais services push ----------
-- Avant : l'adresse d'un « appareil » était libre. La fonction push envoyait alors des requêtes vers n'importe
-- quelle adresse choisie (y compris internes), et le bouton « Tester » renvoyait le début de la réponse (SSRF).
-- NOT VALID : les abonnements existants ne sont pas bloqués (la fonction push ignore ceux hors liste).
alter table public.push_subscriptions drop constraint if exists push_endpoint_check;
alter table public.push_subscriptions add constraint push_endpoint_check check (
  char_length(endpoint) <= 1000 and char_length(p256dh) <= 200 and char_length(auth) <= 100 and
  endpoint ~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/'
) not valid;

-- ---------- 6. Bucket « media » : seulement des fichiers chiffrés ----------
-- Avant : n'importe quel type de fichier (page HTML, etc.) pouvait y être déposé par un membre.
update storage.buckets set allowed_mime_types = array['application/octet-stream'] where id = 'media';

-- ---------- 7. Aucune fonction appelable sans être connecté ----------
-- Par défaut, Postgres (PUBLIC) et Supabase (anon) donnent le droit d'appeler toutes les fonctions avec la seule
-- clé publique de l'appli, sans compte. On le retire partout, en gardant les droits des comptes connectés
-- (authenticated) et de la fonction push (service_role). Les fonctions des extensions ne sont pas touchées.
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind in ('f', 'p')
       and p.proname not in ('widget_events', 'widget_lists', 'widget_check')  -- widget.sql : appelées par les widgets Android avec leur propre jeton
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    if has_function_privilege('authenticated', f, 'EXECUTE') then execute format('grant execute on function %s to authenticated', f); end if;
    if has_function_privilege('service_role', f, 'EXECUTE') then execute format('grant execute on function %s to service_role', f); end if;
    execute format('revoke execute on function %s from public, anon', f);
  end loop;
end $$;
-- Fonctions créées plus tard : pas d'accès sans compte non plus
alter default privileges in schema public revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon;
-- Même chose pour les tables : sans compte, aucun accès (les règles RLS les protégeaient déjà)
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;


-- #####################################################################
-- deleted-preview.sql
-- #####################################################################
-- =====================================================================
-- LePtiGrp - message supprimé : aperçu sur l'accueil + notification effacée. Relançable sans risque.
-- À lancer APRÈS activity.sql, snap.sql et security2.sql (à relancer si activity.sql est relancé).
--   1. my_conversations() renvoie aussi last_deleted / last_media_kind : l'accueil affiche
--      « Message supprimé » / « Photo supprimée ».
--      + members : nombre de membres (remplace l'appel séparé à conv_sizes())
--   2. delete_message() prévient la fonction push (event 'deleted') : la notif déjà affichée
--      chez les autres remplace le texte par « Message supprimé » (fonction push à redéployer).
-- =====================================================================

-- ---------- 1. Liste des convs ----------
alter table public.messages add column if not exists tool_new boolean not null default false;  -- tool-created.sql
drop function if exists public.my_conversations();
create function public.my_conversations()
returns table (
  id uuid, is_group boolean, name text, avatar_url text, other_user_id uuid,
  is_favorite boolean, notify_all boolean, notify_mentions boolean, notify_pins boolean,
  last_message_at timestamptz, last_content text, last_author text, unread int,
  last_ciphertext text, last_epoch int, last_author_id uuid, last_client_id uuid,
  show_tools text[], notify_tools text[], last_kind text,
  last_deleted boolean, last_media_kind text, members int)
language sql stable security definer set search_path = public as $$
  select c.id, c.is_group,
         case when c.is_group then c.name else op.display_name end,
         case when c.is_group then c.avatar_url else op.avatar_url end,
         op.id,
         m.is_favorite, m.notify_all, m.notify_mentions, m.notify_pins,
         c.last_message_at, lm.content, la.display_name,
         (select count(*)::int from messages x where x.conversation_id = c.id
             and x.created_at > m.last_read_at and x.author_id <> auth.uid()
             and (x.kind = 'msg' or x.tool = any(sa.v) or x.tool_new)),
         lm.ciphertext, lm.epoch, lm.author_id, lm.client_id,
         m.show_tools, m.notify_tools, lm.kind,
         lm.deleted_at is not null, lm.media_kind,
         (select count(*)::int from members y where y.conversation_id = c.id)
    from members m
    join conversations c on c.id = m.conversation_id
    join profiles me on me.id = m.user_id
    cross join lateral (select coalesce(m.show_tools, me.show_tools_default) as v) sa
    left join lateral (
      select p.* from members o join profiles p on p.id = o.user_id
       where not c.is_group and o.conversation_id = c.id and o.user_id <> auth.uid() limit 1) op on true
    left join lateral (
      select * from messages x where x.conversation_id = c.id
         and (m.hidden_at is null or x.created_at > m.hidden_at)
         and (x.kind in ('msg', 'member') or x.tool = any(sa.v) or x.tool_new)
       order by x.created_at desc limit 1) lm on true
    left join profiles la on la.id = lm.author_id
   where m.user_id = auth.uid()
     and (m.hidden_at is null or c.last_message_at > m.hidden_at)
   order by m.is_favorite desc, c.last_message_at desc;
$$;
revoke all on function public.my_conversations() from public, anon;
grant execute on function public.my_conversations() to authenticated;

-- ---------- 2. Supprimer un message (même version que security2.sql) ----------
create or replace function public.delete_message(msg bigint)
returns void language plpgsql security definer set search_path = public as $$
declare m messages; secret text;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  select * into m from messages where id = msg;
  if not found or m.deleted_at is not null then return; end if;
  if not (coalesce(m.author_id = auth.uid(), false) or coalesce(public.can(m.conversation_id, 'delete_others'), false)) then
    raise exception 'Tu ne peux supprimer que tes messages';
  end if;
  -- un message épinglé est d'abord désépinglé (sans passer par « update of pinned_at » s'il ne l'était pas : pas de notif)
  if m.pinned_at is not null then
    update messages set pinned_at = null, pinned_until = null, pinned_by = null where id = msg;
  end if;
  update messages set content = null, ciphertext = null, has_media = false, mentions = '{}', mention_all = false,
         poll_id = null, deleted_at = now(), deleted_by = auth.uid()
   where id = msg;
  delete from message_reactions where message_id = msg;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is not null then
    -- photo : fichier media/<conv>/<client_id>
    if m.has_media and m.client_id is not null then
      perform net.http_post(
        url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
        body := jsonb_build_object('event', 'purge_file', 'conv', m.conversation_id, 'file', m.client_id)
      );
    end if;
    -- notif déjà reçue par les autres : son texte est remplacé par « Message supprimé » (deleted-preview.sql)
    perform net.http_post(
      url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
      body := jsonb_build_object('event', 'deleted', 'message_id', msg)
    );
  end if;
end $$;
revoke all on function public.delete_message(bigint) from public, anon;
grant execute on function public.delete_message(bigint) to authenticated;

commit;
