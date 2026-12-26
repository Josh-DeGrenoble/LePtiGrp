-- LePtiGrp - Widgets Android : lecture seule des événements des 7 prochains jours avec un jeton dédié.
-- Le widget n'a ni le mot de passe, ni la session, ni les clés de chiffrement : son jeton ne permet QUE widget_events().
-- Seule l'empreinte du jeton est gardée en base. À lancer après security2.sql (relançable sans risque).

create table if not exists public.widget_tokens (
  hash       bytea primary key,
  user_id    uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now()
);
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

-- Événements visibles par le propriétaire du jeton entre p_from et p_from + 6 jours (récurrents : le widget calcule les dates)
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
      'scope', case when e.conversation_id is not null then 'conv' when cardinality(e.participants) > 1 then 'friends' else 'solo' end,
      'refused', exists (select 1 from event_replies r where r.event_id = e.id and r.user_id = me and not r.going)
    ) order by e.day, e.at_time nulls first)
    from events e
    where case when e.conversation_id is null then me = any(e.participants)
               else exists (select 1 from members m where m.conversation_id = e.conversation_id and m.user_id = me) end
      and e.day <= p_from + 6
      and case when e.repeat is null then coalesce(e.end_day, e.day) >= p_from
               else e.repeat_until is null or e.repeat_until + (coalesce(e.end_day, e.day) - e.day) >= p_from end
  ), '[]'::jsonb));
end $$;

revoke execute on function public.widget_link() from public, anon;
revoke execute on function public.widget_unlink() from public, anon;
grant execute on function public.widget_link() to authenticated;
grant execute on function public.widget_unlink() to authenticated;
-- Seule fonction appelable sans être connecté : le jeton (244 bits au hasard) fait office de clé
revoke execute on function public.widget_events(text, date) from public;
grant execute on function public.widget_events(text, date) to anon, authenticated;
