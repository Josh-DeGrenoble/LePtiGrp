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
