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
