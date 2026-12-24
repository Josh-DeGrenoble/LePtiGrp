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
