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
