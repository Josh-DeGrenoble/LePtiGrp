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
