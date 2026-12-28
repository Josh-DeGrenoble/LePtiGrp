-- LePtiGrp - Père Noël secret (5e outil du menu ▽) : tirage au sort où chacun offre un cadeau à une personne.
-- Partagé comme les autres outils (moi seul / une conv / avec des amis). Chacun peut écrire ses idées de cadeau.
-- Le tirage est fait par le serveur (draw_santa) et rangé dans santa_pairs : chacun ne peut lire QUE sa propre
-- cible (RLS giver = auth.uid()), même pas le créateur du tirage.
-- Personnes sans l'appli (santa_guests) : ajoutées par l'organisateur avec leur mail, elles reçoivent leur cible par mail.
-- Exclusions (santa_exclusions) : « X ne tire pas Y », visibles seulement par l'organisateur.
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

-- Personnes sans l'appli : le nom est visible par tous les participants, l'adresse (table à part) par l'organisateur seul
create table if not exists public.santa_guests (
  id       uuid primary key default gen_random_uuid(),
  santa_id uuid not null references public.santas on delete cascade,
  name     text not null check (char_length(name) between 1 and 40),
  at       timestamptz not null default now()
);
create index if not exists santa_guests_santa_idx on public.santa_guests (santa_id);
create table if not exists public.santa_guest_mails (
  guest_id uuid primary key references public.santa_guests on delete cascade,
  santa_id uuid not null references public.santas on delete cascade,
  email    text not null check (char_length(email) <= 254 and email ~ '^[^[:space:]@<>,;"]+@[^[:space:]@<>,;"]+[.][^[:space:]@<>,;"]+$'),
  status   text check (status in ('pending', 'sent', 'error')),  -- null = pas encore de tirage
  error    text,
  sends    int not null default 0,                               -- nombre d'envois (limité : voir queue_santa_mails)
  sent_at  timestamptz
);
create unique index if not exists santa_guest_mails_once on public.santa_guest_mails (santa_id, lower(email));

-- Le tirage accepte aussi des personnes sans l'appli, des deux côtés
alter table public.santa_pairs drop constraint if exists santa_pairs_pkey;
alter table public.santa_pairs alter column giver drop not null, alter column receiver drop not null;
alter table public.santa_pairs add column if not exists giver_guest uuid references public.santa_guests on delete cascade;
alter table public.santa_pairs add column if not exists receiver_guest uuid references public.santa_guests on delete cascade;
alter table public.santa_pairs drop constraint if exists santa_pairs_who;
alter table public.santa_pairs add constraint santa_pairs_who
  check (num_nonnulls(giver, giver_guest) = 1 and num_nonnulls(receiver, receiver_guest) = 1);
create unique index if not exists santa_pairs_giver on public.santa_pairs (santa_id, giver);
create unique index if not exists santa_pairs_giver_guest on public.santa_pairs (santa_id, giver_guest);

-- Exclusions : `giver` ne peut pas tirer `receiver` (compte ou personne sans l'appli, d'où l'absence de clé étrangère)
create table if not exists public.santa_exclusions (
  santa_id uuid not null references public.santas on delete cascade,
  giver    uuid not null,
  receiver uuid not null,
  primary key (santa_id, giver, receiver),
  check (giver <> receiver)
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

-- Organisateur : le créateur (tant qu'il a encore accès), ou un super admin du groupe
create or replace function public.santa_admin(s uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (owner_id = auth.uid() and tool_access(conversation_id, participants)) or (conversation_id is not null and my_role(conversation_id) = 'super_admin')
                   from santas where id = s), false)
$$;

create or replace function public.santa_open(s uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select drawn_at is null from santas where id = s), false)
$$;

-- `u` (compte ou personne sans l'appli) est-il dans ce tirage ?
create or replace function public.santa_has(s uuid, u uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from santa_players where santa_id = s and user_id = u)
      or exists (select 1 from santa_guests where santa_id = s and id = u)
$$;
revoke all on function public.santa_has(uuid, uuid) from public, anon;
grant execute on function public.santa_has(uuid, uuid) to authenticated;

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

-- Personnes sans l'appli : ajoutées par add_santa_guest, retirées par l'organisateur avant le tirage
alter table public.santa_guests enable row level security;
drop policy if exists "santa guests read" on public.santa_guests;
create policy "santa guests read" on public.santa_guests for select to authenticated using (public.can_access_santa(santa_id));
drop policy if exists "santa guests remove" on public.santa_guests;
create policy "santa guests remove" on public.santa_guests for delete to authenticated using (public.santa_admin(santa_id) and public.santa_open(santa_id));
revoke all on public.santa_guests from anon, authenticated;
grant select, delete on public.santa_guests to authenticated;

alter table public.santa_guest_mails enable row level security;
drop policy if exists "santa guest mails read" on public.santa_guest_mails;
create policy "santa guest mails read" on public.santa_guest_mails for select to authenticated using (public.santa_admin(santa_id));
revoke all on public.santa_guest_mails from anon, authenticated;
grant select on public.santa_guest_mails to authenticated;

alter table public.santa_exclusions enable row level security;
drop policy if exists "santa exclusions read" on public.santa_exclusions;
create policy "santa exclusions read" on public.santa_exclusions for select to authenticated using (public.santa_admin(santa_id));
drop policy if exists "santa exclusions add" on public.santa_exclusions;
create policy "santa exclusions add" on public.santa_exclusions for insert to authenticated
  with check (public.santa_admin(santa_id) and public.santa_open(santa_id) and public.santa_has(santa_id, giver) and public.santa_has(santa_id, receiver));
drop policy if exists "santa exclusions remove" on public.santa_exclusions;
create policy "santa exclusions remove" on public.santa_exclusions for delete to authenticated using (public.santa_admin(santa_id) and public.santa_open(santa_id));
revoke all on public.santa_exclusions from anon, authenticated;
grant select, insert, delete on public.santa_exclusions to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table public.santas; exception when others then null; end;
  begin alter publication supabase_realtime add table public.santa_players; exception when others then null; end;
  begin alter publication supabase_realtime add table public.santa_guests; exception when others then null; end;
  begin alter publication supabase_realtime add table public.santa_guest_mails; exception when others then null; end;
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

-- ---------- Personnes sans l'appli ------------------------------------
create or replace function public.add_santa_guest(s uuid, guest_name text, guest_email text)
returns uuid language plpgsql security definer set search_path = public as $$
declare g uuid; nm text := left(trim(regexp_replace(coalesce(guest_name, ''), '[[:cntrl:]]', '', 'g')), 40); em text := trim(coalesce(guest_email, ''));
begin
  if not santa_admin(s) then raise exception 'Seul l''organisateur peut ajouter quelqu''un par mail'; end if;
  if not santa_open(s) then raise exception 'Le tirage est déjà fait'; end if;
  if nm = '' then raise exception 'Écris son prénom'; end if;
  if em !~ '^[^[:space:]@<>,;"]+@[^[:space:]@<>,;"]+[.][^[:space:]@<>,;"]+$' or char_length(em) > 254 then raise exception 'Adresse mail invalide'; end if;
  if (select count(*) from santa_guests where santa_id = s) >= 30 then raise exception '30 personnes par mail au maximum'; end if;
  if exists (select 1 from santa_guest_mails where santa_id = s and lower(email) = lower(em)) then raise exception 'Cette adresse est déjà dans la liste'; end if;
  insert into santa_guests (santa_id, name) values (s, nm) returning id into g;
  insert into santa_guest_mails (guest_id, santa_id, email) values (g, s, em);
  return g;
end $$;
revoke all on function public.add_santa_guest(uuid, text, text) from public, anon;
grant execute on function public.add_santa_guest(uuid, text, text) to authenticated;

-- Quelqu'un quitte le tirage : ses exclusions partent avec
create or replace function public.santa_drop_exclusions()
returns trigger language plpgsql security definer set search_path = public as $$
declare who uuid := (case when tg_table_name = 'santa_guests' then to_jsonb(old)->>'id' else to_jsonb(old)->>'user_id' end)::uuid;
begin
  delete from santa_exclusions where santa_id = old.santa_id and who in (giver, receiver);
  return null;
end $$;
revoke all on function public.santa_drop_exclusions() from public, anon, authenticated;
drop trigger if exists on_santa_leave on public.santa_players;
create trigger on_santa_leave after delete on public.santa_players for each row execute function public.santa_drop_exclusions();
drop trigger if exists on_santa_leave on public.santa_guests;
create trigger on_santa_leave after delete on public.santa_guests for each row execute function public.santa_drop_exclusions();

-- ---------- Tirage au sort --------------------------------------------
-- 1. Mélange les participants en un seul cercle (chacun offre au suivant), en recommençant tant qu'une exclusion est touchée.
-- 2. Exclusions trop serrées pour un cercle : recherche exacte (couplage), où deux personnes peuvent s'offrir l'une à l'autre.
-- 3. Toujours rien : aucun tirage n'est possible, on le dit.
create or replace function public.draw_santa(s uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  p uuid[]; n int; i int; j int; t int; ok boolean;
  bad boolean[];        -- bad[(i-1)*n + j] : i ne peut pas offrir à j
  o int[];              -- ordre du cercle
  target int[];         -- target[i] = j : i offre à j
  giver_of int[];       -- l'inverse
  reached_by int[]; queue int[]; u int; head int; free_one int; nxt int;
begin
  if not santa_admin(s) then raise exception 'Seul l''organisateur peut lancer le tirage'; end if;
  perform 1 from santas where id = s and drawn_at is null for update;
  if not found then raise exception 'Le tirage est déjà fait'; end if;
  -- (partout ici : « x := (select …) » et pas « select … into x », que l'éditeur SQL de Supabase prend pour une création de table)
  p := (select array_agg(x.id order by random())
    from (select user_id as id from santa_players where santa_id = s union all select id from santa_guests where santa_id = s) x);
  n := coalesce(cardinality(p), 0);
  if n < 3 then raise exception 'Il faut au moins 3 participants'; end if;

  bad := (select array_agg(a = b or exists (select 1 from santa_exclusions e where e.santa_id = s and e.giver = p[a] and e.receiver = p[b]) order by a, b)
    from generate_series(1, n) a, generate_series(1, n) b);

  for t in 1..300 loop
    o := (select array_agg(k order by random()) from generate_series(1, n) k);
    ok := true;
    for i in 1..n loop
      if bad[(o[i] - 1) * n + o[(i % n) + 1]] then ok := false; exit; end if;
    end loop;
    exit when ok;
  end loop;

  target := array_fill(0, array[n]);
  if ok then
    for i in 1..n loop target[o[i]] := o[(i % n) + 1]; end loop;
  else
    giver_of := array_fill(0, array[n]);
    for i in 1..n loop
      reached_by := array_fill(0, array[n]); queue := array[i]; head := 1; free_one := 0;
      while free_one = 0 and head <= cardinality(queue) loop
        u := queue[head]; head := head + 1;
        for j in select k from generate_series(1, n) k order by random() loop
          if reached_by[j] <> 0 or bad[(u - 1) * n + j] then continue; end if;
          reached_by[j] := u;
          if giver_of[j] = 0 then free_one := j; exit; end if;
          queue := queue || giver_of[j];
        end loop;
      end loop;
      if free_one = 0 then raise exception 'Aucun tirage possible avec ces exclusions : retires-en au moins une.'; end if;
      loop  -- remonte le chemin en décalant les cibles déjà données
        u := reached_by[free_one]; nxt := target[u];
        giver_of[free_one] := u; target[u] := free_one;
        exit when u = i;
        free_one := nxt;
      end loop;
    end loop;
  end if;

  delete from santa_pairs where santa_id = s;
  insert into santa_pairs (santa_id, giver, giver_guest, receiver, receiver_guest)
    select s, case when gg.id is null then p[k] end, gg.id, case when rg.id is null then p[target[k]] end, rg.id
      from generate_series(1, n) k
      left join santa_guests gg on gg.id = p[k]
      left join santa_guests rg on rg.id = p[target[k]];
  perform set_config('leptigrp.santa', 'on', true);
  update santas set drawn_at = now() where id = s;
  perform set_config('leptigrp.santa', '', true);
  perform queue_santa_mails(s, null);
end $$;

-- Demande l'envoi des mails du tirage (à tous, ou à une seule personne). L'envoi est fait par la fonction push
-- (event 'santa_mails'), qui note le résultat dans santa_guest_mails. 10 envois au plus par personne.
create or replace function public.queue_santa_mails(s uuid, only_guest uuid)
returns void language plpgsql security definer set search_path = public as $$
declare secret text;
begin
  update santa_guest_mails set status = 'error', error = 'Trop d''envois à cette adresse'
   where santa_id = s and (only_guest is null or guest_id = only_guest) and sends >= 10;
  update santa_guest_mails set status = 'pending', error = null, sent_at = null, sends = sends + 1
   where santa_id = s and (only_guest is null or guest_id = only_guest) and sends < 10;
  if not found then return; end if;
  secret := (select decrypted_secret from vault.decrypted_secrets where name = 'push_secret');
  if secret is null then return; end if;
  perform net.http_post(
    url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
    body := jsonb_build_object('event', 'santa_mails', 'santa_id', s));
end $$;
revoke all on function public.queue_santa_mails(uuid, uuid) from public, anon, authenticated;

-- Après le tirage : renvoyer le mail d'une personne, en corrigeant son adresse si besoin (la cible ne change pas)
create or replace function public.resend_santa_mail(g uuid, new_email text)
returns void language plpgsql security definer set search_path = public as $$
declare s uuid; em text := trim(coalesce(new_email, ''));
begin
  s := (select santa_id from santa_guests where id = g);
  if s is null or not santa_admin(s) then raise exception 'Seul l''organisateur peut renvoyer le mail'; end if;
  if santa_open(s) then raise exception 'Le tirage n''est pas encore fait'; end if;
  if em !~ '^[^[:space:]@<>,;"]+@[^[:space:]@<>,;"]+[.][^[:space:]@<>,;"]+$' or char_length(em) > 254 then raise exception 'Adresse mail invalide'; end if;
  if exists (select 1 from santa_guest_mails where santa_id = s and guest_id <> g and lower(email) = lower(em)) then raise exception 'Cette adresse est déjà dans la liste'; end if;
  update santa_guest_mails set email = em where guest_id = g;
  perform queue_santa_mails(s, g);
end $$;
revoke all on function public.resend_santa_mail(uuid, text) from public, anon;
grant execute on function public.resend_santa_mail(uuid, text) to authenticated;

-- Annule le tirage (pour ajouter quelqu'un, ou le refaire) : les cibles sont effacées
create or replace function public.reset_santa(s uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not santa_admin(s) then raise exception 'Seul l''organisateur peut annuler le tirage'; end if;
  delete from santa_pairs where santa_id = s;
  update santa_guest_mails set status = null, error = null, sent_at = null where santa_id = s;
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

-- Personne sans l'appli ajoutée / retirée (jamais son adresse ; les exclusions ne sont pas annoncées)
create or replace function public.activity_santa_guest()
returns trigger language plpgsql security definer set search_path = public as $$
declare s santas; r santa_guests := coalesce(new, old);
begin
  if pg_trigger_depth() > 1 then return null; end if;
  s := (select x from santas x where x.id = r.santa_id);
  if s.conversation_id is null then return null; end if;
  perform log_activity(s.conversation_id, 'santa', s.id, s.title, case when tg_op = 'INSERT' then '+ ' else '− ' end || r.name || ' (par mail)');
  return null;
end $$;
drop trigger if exists on_santa_guest_activity on public.santa_guests;
create trigger on_santa_guest_activity after insert or delete on public.santa_guests
  for each row execute function public.activity_santa_guest();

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

revoke all on function public.santa_seed_players(), public.activity_santa(), public.activity_santa_player(), public.activity_santa_guest(), public.notify_santa_draw()
  from public, anon, authenticated;

-- La fonction push lit ces tables (sinon « permission denied » pour service_role)
grant all on public.santas, public.santa_players, public.santa_pairs, public.santa_guests, public.santa_guest_mails, public.santa_exclusions to service_role;
