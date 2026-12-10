-- LePtiGrp - partager un outil après sa création (pense-bête, comptes, sondage, événement)
-- Seulement s'il n'est PAS lié à une conv (Moi seul ou Avec des amis). On ajoute des amis, on n'en retire pas.
-- Les participants restent non modifiables en direct (security.sql) : tout passe par share_tool().
-- Relançable. À lancer après tools.sql et calendar.sql.

create or replace function public.share_tool(kind text, tool uuid, add uuid[])
returns uuid[] language plpgsql security definer set search_path = public as $$
declare
  tbl text := case kind when 'notes' then 'lists' when 'accounts' then 'ledgers' when 'polls' then 'polls' when 'calendar' then 'events' end;
  conv uuid; parts uuid[]; added uuid[]; secret text;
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

  -- notif aux nouveaux venus (fonction push, événement « shared »)
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is not null then
    perform net.http_post(
      url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
      body := jsonb_build_object('event', 'shared', 'kind', kind, 'tool_id', tool, 'actor', auth.uid(), 'to', to_jsonb(added)));
  end if;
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
