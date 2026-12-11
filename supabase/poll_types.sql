-- =====================================================================
-- LePtiGrp - types de réponses aux sondages
-- À lancer après tools.sql, tools2.sql, activity.sql et security.sql. Relançable.
--   choice  : choix (existant, votes dans poll_votes)
--   stars   : note de 1 à 5 étoiles
--   scale   : note de 1 à 10
--   percent : pourcentage de 0 à 100
--   number  : nombre libre
--   text    : texte libre (500 caractères max)
-- Les réponses autres que « choice » : une ligne par personne dans poll_answers.
-- =====================================================================

alter table public.polls add column if not exists kind text not null default 'choice';
alter table public.polls drop constraint if exists polls_kind_check;
alter table public.polls add constraint polls_kind_check
  check (kind in ('choice', 'stars', 'scale', 'percent', 'number', 'text'));
-- Un sondage sans choix n'a pas de réponses à cocher
alter table public.polls drop constraint if exists polls_options_check;
alter table public.polls add constraint polls_options_check
  check (cardinality(options) <= 31 and (kind <> 'choice' or cardinality(options) >= 2));

create table if not exists public.poll_answers (
  poll_id    uuid not null references public.polls on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles on delete cascade,
  value      numeric,
  body       text check (char_length(body) <= 500),
  updated_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);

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
  select * into p from polls where id = coalesce(new.poll_id, old.poll_id);
  if p.closes_at <= now() then raise exception 'Ce sondage est clôturé'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if p.id is null or p.kind = 'choice' then raise exception 'Ce sondage se vote par choix'; end if;
  if p.kind = 'text' then
    new.value := null; new.body := trim(new.body);
    if coalesce(new.body, '') = '' then raise exception 'Réponse vide'; end if;
  else
    new.body := null;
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

-- Mises à jour en direct
do $$ begin
  alter publication supabase_realtime add table public.poll_answers;
exception when duplicate_object then null;
end $$;
