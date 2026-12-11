-- =====================================================================
-- LePtiGrp - types de réponses aux sondages
-- À lancer après tools.sql, tools2.sql, activity.sql et security.sql. Relançable.
--   choice  : choix (existant, votes dans poll_votes)
--   stars   : note de 1 à 5 étoiles
--   scale   : note de 1 à 10
--   percent : pourcentage de 0 à 100
--   number  : nombre libre
--   text    : texte libre (500 caractères max)
-- Les réponses autres que « choice » : une ligne par personne dans poll_answers
-- (texte + « plusieurs réponses possibles » : jusqu'à 20 réponses par personne, numérotées n).
-- Option « vote ensuite » (texte) : une fois les réponses clôturées, chacun vote pour les réponses données,
-- avec votes_per_person votes (poll_answer_votes), jusqu'à vote_closes_at.
-- =====================================================================

alter table public.polls add column if not exists kind text not null default 'choice';
alter table public.polls drop constraint if exists polls_kind_check;
alter table public.polls add constraint polls_kind_check
  check (kind in ('choice', 'stars', 'scale', 'percent', 'number', 'text'));
-- Un sondage sans choix n'a pas de réponses à cocher
alter table public.polls drop constraint if exists polls_options_check;
alter table public.polls add constraint polls_options_check
  check (cardinality(options) <= 31 and (kind <> 'choice' or cardinality(options) >= 2));

alter table public.polls add column if not exists vote_after boolean not null default false;
alter table public.polls add column if not exists votes_per_person smallint not null default 1;
alter table public.polls add column if not exists vote_closes_at timestamptz;
alter table public.polls drop constraint if exists polls_votes_per_person_check;
alter table public.polls add constraint polls_votes_per_person_check check (votes_per_person between 1 and 10);

create table if not exists public.poll_answers (
  poll_id    uuid not null references public.polls on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles on delete cascade,
  n          smallint not null default 0,  -- numéro de la réponse (0 si une seule réponse)
  value      numeric,
  body       text check (char_length(body) <= 500),
  updated_at timestamptz not null default now(),
  primary key (poll_id, user_id, n)
);
-- 1re version de ce fichier : clé (poll_id, user_id) sans n
alter table public.poll_answers add column if not exists n smallint not null default 0;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'poll_answers_pkey' and pg_get_constraintdef(oid) ilike '%, n)%') then
    alter table public.poll_answers drop constraint if exists poll_answers_pkey;
    alter table public.poll_answers add constraint poll_answers_pkey primary key (poll_id, user_id, n);
  end if;
end $$;

alter table public.poll_answers enable row level security;
drop policy if exists "answers read" on public.poll_answers;
create policy "answers read" on public.poll_answers for select to authenticated using (public.can_access_poll(poll_id));
drop policy if exists "answers own" on public.poll_answers;
create policy "answers own" on public.poll_answers for insert to authenticated
  with check (user_id = auth.uid() and public.can_access_poll(poll_id));
drop policy if exists "answers edit" on public.poll_answers;
create policy "answers edit" on public.poll_answers for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.can_access_poll(poll_id));
drop policy if exists "answers remove" on public.poll_answers;
create policy "answers remove" on public.poll_answers for delete to authenticated using (user_id = auth.uid());

revoke all on public.poll_answers from anon;
grant select, insert, update, delete on public.poll_answers to authenticated;
grant all on public.poll_answers to service_role;

-- Réponse valide pour le type du sondage, sondage pas clôturé
create or replace function public.check_answer()
returns trigger language plpgsql security definer set search_path = public as $$
declare p polls;
begin
  -- suppression en cascade (sondage ou compte supprimé) : toujours permise
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  select * into p from polls where id = coalesce(new.poll_id, old.poll_id);
  if tg_op = 'DELETE' and p.id is null then return old; end if;
  if p.closes_at <= now() then raise exception 'Ce sondage est clôturé'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if p.id is null or p.kind = 'choice' then raise exception 'Ce sondage se vote par choix'; end if;
  if p.kind = 'text' then
    new.value := null; new.body := trim(new.body);
    if coalesce(new.body, '') = '' then raise exception 'Réponse vide'; end if;
    if new.n not between 0 and 19 or (not p.multiple and new.n <> 0) then raise exception 'Trop de réponses'; end if;
  else
    new.body := null; new.n := 0;
    if new.value is null then raise exception 'Réponse vide'; end if;
    if p.kind <> 'number' and new.value <> round(new.value) then raise exception 'Note invalide'; end if;
    if (p.kind = 'stars' and new.value not between 1 and 5)
      or (p.kind = 'scale' and new.value not between 1 and 10)
      or (p.kind = 'percent' and new.value not between 0 and 100)
      or (p.kind = 'number' and abs(new.value) >= 1e12) then raise exception 'Note hors limites'; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.check_answer() from public, anon, authenticated;
drop trigger if exists on_answer_check on public.poll_answers;
create trigger on_answer_check before insert or update or delete on public.poll_answers
  for each row execute function public.check_answer();

-- Activité dans la conv : « a répondu « ★★★★☆ » »
create or replace function public.activity_answer()
returns trigger language plpgsql security definer set search_path = public as $$
declare p polls; v text;
begin
  if tg_op = 'UPDATE' and new.value is not distinct from old.value and new.body is not distinct from old.body then return null; end if;
  select * into p from polls where id = new.poll_id;
  if p.conversation_id is null then return null; end if;
  v := case p.kind
    when 'stars'   then repeat('★', new.value::int) || repeat('☆', 5 - new.value::int)
    when 'scale'   then new.value::int || '/10'
    when 'percent' then new.value::int || ' %'
    when 'number'  then replace(trim(to_char(new.value, 'FM999999999990.##')), '.', ',')
    else case when char_length(new.body) > 60 then left(new.body, 59) || '…' else new.body end
  end;
  v := rtrim(v, ',');
  perform log_activity(p.conversation_id, 'poll', p.id, p.question, 'a répondu « ' || v || ' »');
  return null;
end $$;
revoke all on function public.activity_answer() from public, anon, authenticated;
drop trigger if exists on_answer_activity on public.poll_answers;
create trigger on_answer_activity after insert or update on public.poll_answers
  for each row execute function public.activity_answer();

-- ---------- Vote sur les réponses (option « vote ensuite ») ----------
create table if not exists public.poll_answer_votes (
  poll_id uuid not null,
  voter   uuid not null default auth.uid() references public.profiles on delete cascade,
  author  uuid not null,
  n       smallint not null,
  primary key (poll_id, voter, author, n),
  foreign key (poll_id, author, n) references public.poll_answers (poll_id, user_id, n) on delete cascade
);
alter table public.poll_answer_votes enable row level security;
drop policy if exists "answer votes read" on public.poll_answer_votes;
create policy "answer votes read" on public.poll_answer_votes for select to authenticated using (public.can_access_poll(poll_id));
drop policy if exists "answer votes own" on public.poll_answer_votes;
create policy "answer votes own" on public.poll_answer_votes for insert to authenticated
  with check (voter = auth.uid() and public.can_access_poll(poll_id));
drop policy if exists "answer votes remove" on public.poll_answer_votes;
create policy "answer votes remove" on public.poll_answer_votes for delete to authenticated using (voter = auth.uid());
revoke all on public.poll_answer_votes from anon;
grant select, insert, delete on public.poll_answer_votes to authenticated;
grant all on public.poll_answer_votes to service_role;

-- Vote ouvert seulement : réponses clôturées, vote pas encore clôturé, pas plus de votes_per_person
create or replace function public.check_answer_vote()
returns trigger language plpgsql security definer set search_path = public as $$
declare p polls;
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;  -- cascade
  select * into p from polls where id = coalesce(new.poll_id, old.poll_id);
  if tg_op = 'DELETE' and p.id is null then return old; end if;
  if p.id is null or not p.vote_after then raise exception 'Pas de vote sur ce sondage'; end if;
  if p.closes_at is null or p.closes_at > now() then raise exception 'Le vote commence à la clôture des réponses'; end if;
  if p.vote_closes_at <= now() then raise exception 'Le vote est clôturé'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if (select count(*) from poll_answer_votes where poll_id = new.poll_id and voter = new.voter) >= p.votes_per_person then
    raise exception 'Tu as déjà utilisé tes % vote(s)', p.votes_per_person;
  end if;
  return new;
end $$;
revoke all on function public.check_answer_vote() from public, anon, authenticated;
drop trigger if exists on_answer_vote_check on public.poll_answer_votes;
create trigger on_answer_vote_check before insert or delete on public.poll_answer_votes
  for each row execute function public.check_answer_vote();

-- Activité : « a voté pour « … » »
create or replace function public.activity_answer_vote()
returns trigger language plpgsql security definer set search_path = public as $$
declare p polls; b text;
begin
  select * into p from polls where id = new.poll_id;
  if p.conversation_id is null then return null; end if;
  select body into b from poll_answers where poll_id = new.poll_id and user_id = new.author and n = new.n;
  perform log_activity(p.conversation_id, 'poll', p.id, p.question,
    'a voté pour « ' || case when char_length(b) > 60 then left(b, 59) || '…' else coalesce(b, '?') end || ' »');
  return null;
end $$;
revoke all on function public.activity_answer_vote() from public, anon, authenticated;
drop trigger if exists on_answer_vote_activity on public.poll_answer_votes;
create trigger on_answer_vote_activity after insert on public.poll_answer_votes
  for each row execute function public.activity_answer_vote();

-- Clôturer le vote maintenant (ou le rouvrir avec null)
create or replace function public.close_poll_vote(p uuid, at_ timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare pl polls;
begin
  select * into pl from polls where id = p;
  if pl.id is null or not tool_access(pl.conversation_id, pl.participants) then raise exception 'Sondage introuvable'; end if;
  if not tool_right(pl.conversation_id, 'poll') then raise exception 'Tu n''as pas le droit de clôturer ce sondage'; end if;
  update polls set vote_closes_at = at_ where id = p;
end $$;
revoke all on function public.close_poll_vote(uuid, timestamptz) from public, anon;
grant execute on function public.close_poll_vote(uuid, timestamptz) to authenticated;

-- Mises à jour en direct
do $$
declare t text;
begin
  foreach t in array array['poll_answers', 'poll_answer_votes'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;
