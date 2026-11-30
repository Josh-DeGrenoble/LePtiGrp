-- LePtiGrp - Père Noël secret (5e outil du menu ▽) : tirage au sort où chacun offre un cadeau à une personne.
-- Partagé comme les autres outils (moi seul / une conv / avec des amis). Chacun peut écrire ses idées de cadeau.
-- Le tirage est fait par le serveur (draw_santa) et rangé dans santa_pairs : chacun ne peut lire QUE sa propre
-- cible (RLS giver = auth.uid()), même pas le créateur du tirage.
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

-- Organisateur : le créateur, ou un super admin du groupe
create or replace function public.santa_admin(s uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select owner_id = auth.uid() or (conversation_id is not null and my_role(conversation_id) = 'super_admin')
                   from santas where id = s), false)
$$;

create or replace function public.santa_open(s uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select drawn_at is null from santas where id = s), false)
$$;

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

do $$ begin
  begin alter publication supabase_realtime add table public.santas; exception when others then null; end;
  begin alter publication supabase_realtime add table public.santa_players; exception when others then null; end;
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

-- ---------- Tirage au sort --------------------------------------------
-- Mélange les participants et forme un seul cercle : chacun offre au suivant (personne ne se tire soi-même).
create or replace function public.draw_santa(s uuid)
returns void language plpgsql security definer set search_path = public as $$
declare p uuid[]; n int; i int;
begin
  if not santa_admin(s) then raise exception 'Seul l''organisateur peut lancer le tirage'; end if;
  perform 1 from santas where id = s and drawn_at is null for update;
  if not found then raise exception 'Le tirage est déjà fait'; end if;
  select array_agg(user_id order by random()) into p from santa_players where santa_id = s;
  n := coalesce(cardinality(p), 0);
  if n < 3 then raise exception 'Il faut au moins 3 participants'; end if;
  delete from santa_pairs where santa_id = s;
  for i in 1..n loop
    insert into santa_pairs (santa_id, giver, receiver) values (s, p[i], p[(i % n) + 1]);
  end loop;
  perform set_config('leptigrp.santa', 'on', true);
  update santas set drawn_at = now() where id = s;
  perform set_config('leptigrp.santa', '', true);
end $$;

-- Annule le tirage (pour ajouter quelqu'un, ou le refaire) : les cibles sont effacées
create or replace function public.reset_santa(s uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not santa_admin(s) then raise exception 'Seul l''organisateur peut annuler le tirage'; end if;
  delete from santa_pairs where santa_id = s;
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

revoke all on function public.santa_seed_players(), public.activity_santa(), public.activity_santa_player(), public.notify_santa_draw()
  from public, anon, authenticated;

-- La fonction push lit ces tables (sinon « permission denied » pour service_role)
grant all on public.santas, public.santa_players, public.santa_pairs to service_role;
