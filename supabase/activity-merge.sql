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
