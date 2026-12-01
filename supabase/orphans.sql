-- =====================================================================
-- LePtiGrp - admin : comptes créés il y a plus d'une semaine et sans aucun ami
-- (souvent des créations de compte ratées). L'admin, ami de tous, ne compte pas. Relançable sans risque.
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

create or replace function public.admin_orphan_accounts()
returns table (id uuid, display_name text, email text, created_at timestamptz, last_sign_in_at timestamptz, convs int)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.is_app_admin() then raise exception 'Réservé à l''admin'; end if;
  return query
  select p.id, p.display_name, u.email::text, p.created_at, u.last_sign_in_at,
         (select count(*)::int from members m where m.user_id = p.id)
    from profiles p
    join auth.users u on u.id = p.id
   where p.deleted_at is null
     and p.created_at < now() - interval '7 days'
     and not exists (select 1 from friendships f where f.user_id = p.id and f.friend_id not in (select user_id from app_admins))
     and not public.orphan_protected(p.id)
   order by p.created_at;
end $$;
revoke all on function public.admin_orphan_accounts() from public, anon;
grant execute on function public.admin_orphan_accounts() to authenticated;

-- Supprime les comptes donnés (seulement s'ils sont toujours « sans ami et > 1 semaine »). Renvoie le nombre supprimé.
create or replace function public.admin_delete_orphans(ids uuid[])
returns int language plpgsql security definer set search_path = public, auth as $$
declare
  admin_sub    text := current_setting('request.jwt.claim.sub', true);
  admin_claims text := current_setting('request.jwt.claims', true);
  target uuid;
  n int := 0;
begin
  if not public.is_app_admin() then raise exception 'Réservé à l''admin'; end if;
  for target in
    select p.id from profiles p
     where p.id = any(ids)
       and p.deleted_at is null
       and p.created_at < now() - interval '7 days'
       and not exists (select 1 from friendships f where f.user_id = p.id and f.friend_id not in (select user_id from app_admins))
       and not public.orphan_protected(p.id)
  loop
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
revoke all on function public.admin_delete_orphans(uuid[]) from public, anon;
grant execute on function public.admin_delete_orphans(uuid[]) to authenticated;
