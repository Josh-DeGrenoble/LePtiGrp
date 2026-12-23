-- LePtiGrp - voter par note /10 ou pourcentage : directement (choix), ou après la clôture des réponses (texte, vote_after)
-- À lancer après poll_types.sql (dont il redéfinit le contrôle et l'activité des votes). Relançable.
-- polls.vote_mode : votes (votes_per_person votes chacun) | scale (note de 1 à 10) | percent (0 à 100 %)
-- Texte : poll_answer_votes (value = la note). Choix notés : poll_choice_votes ; choix cochés : poll_votes, comme avant.

alter table public.polls add column if not exists vote_mode text not null default 'votes';
alter table public.polls drop constraint if exists polls_vote_mode_check;
alter table public.polls add constraint polls_vote_mode_check check (vote_mode in ('votes', 'scale', 'percent'));

alter table public.poll_answer_votes add column if not exists value smallint;

create table if not exists public.poll_choice_votes (
poll_id uuid not null references public.polls on delete cascade,
voter uuid not null default auth.uid() references public.profiles on delete cascade,
option smallint not null,
value smallint,
primary key (poll_id, voter, option)
);
alter table public.poll_choice_votes enable row level security;
drop policy if exists "choice votes read" on public.poll_choice_votes;
create policy "choice votes read" on public.poll_choice_votes for select to authenticated using (public.can_access_poll(poll_id));
drop policy if exists "choice votes own" on public.poll_choice_votes;
create policy "choice votes own" on public.poll_choice_votes for insert to authenticated
with check (voter = auth.uid() and public.can_access_poll(poll_id));
drop policy if exists "choice votes edit" on public.poll_choice_votes;
create policy "choice votes edit" on public.poll_choice_votes for update to authenticated
using (voter = auth.uid()) with check (voter = auth.uid() and public.can_access_poll(poll_id));
drop policy if exists "choice votes remove" on public.poll_choice_votes;
create policy "choice votes remove" on public.poll_choice_votes for delete to authenticated using (voter = auth.uid());
revoke all on public.poll_choice_votes from anon;
grant select, insert, update, delete on public.poll_choice_votes to authenticated;
grant all on public.poll_choice_votes to service_role;

-- Changer une note = mise à jour de sa ligne
drop policy if exists "answer votes edit" on public.poll_answer_votes;
create policy "answer votes edit" on public.poll_answer_votes for update to authenticated
using (voter = auth.uid()) with check (voter = auth.uid() and public.can_access_poll(poll_id));
grant update on public.poll_answer_votes to authenticated;

-- Contrôle commun aux deux tables : vote ouvert, note valide, pas plus de votes_per_person
create or replace function public.check_answer_vote()
returns trigger language plpgsql security definer set search_path = public as $$
declare p polls; used int;
begin
-- suppression en cascade, ou notes replacées par move_choice_votes
if pg_trigger_depth() > 1 then return coalesce(new, old); end if;
if tg_op = 'UPDATE' and to_jsonb(new) - 'value' is distinct from to_jsonb(old) - 'value' then
raise exception 'Seule la note peut changer';
end if;
select * into p from polls where id = coalesce(new.poll_id, old.poll_id);
if tg_op = 'DELETE' and p.id is null then return old; end if;
if tg_table_name = 'poll_choice_votes' then
-- choix : vote direct, tant que le sondage est ouvert
if p.id is null or p.kind <> 'choice' or p.vote_mode = 'votes' then raise exception 'Pas de note sur ce sondage'; end if;
if p.closes_at <= now() then raise exception 'Ce sondage est clôturé'; end if;
else
if p.id is null or not p.vote_after then raise exception 'Pas de vote sur ce sondage'; end if;
if p.closes_at is null or p.closes_at > now() then raise exception 'Le vote commence à la clôture des réponses'; end if;
if p.vote_closes_at <= now() then raise exception 'Le vote est clôturé'; end if;
end if;
if tg_op = 'DELETE' then return old; end if;
if tg_table_name = 'poll_choice_votes' then
if new.option not between 0 and cardinality(p.options) - 1 then raise exception 'Réponse inconnue'; end if;
end if;
if p.vote_mode <> 'votes' then
if new.value is null or (p.vote_mode = 'scale' and new.value not between 1 and 10)
or new.value not between 0 and 100 then raise exception 'Note hors limites'; end if;
return new;
end if;
new.value := null;
if tg_op = 'INSERT' then
select count(*) into used from poll_answer_votes where poll_id = new.poll_id and voter = new.voter;
if used >= p.votes_per_person then raise exception 'Tu as déjà utilisé tes % vote(s)', p.votes_per_person; end if;
end if;
return new;
end $$;
revoke all on function public.check_answer_vote() from public, anon, authenticated;
drop trigger if exists on_answer_vote_check on public.poll_answer_votes;
create trigger on_answer_vote_check before insert or update or delete on public.poll_answer_votes
for each row execute function public.check_answer_vote();
drop trigger if exists on_choice_vote_check on public.poll_choice_votes;
create trigger on_choice_vote_check before insert or update or delete on public.poll_choice_votes
for each row execute function public.check_answer_vote();

-- Activité : « a voté pour « … » » ; avec des notes, une seule ligne par personne (« a donné ses notes »)
create or replace function public.activity_answer_vote()
returns trigger language plpgsql security definer set search_path = public as $$
declare p polls; b text; used int;
begin
if pg_trigger_depth() > 1 and tg_table_name = 'poll_choice_votes' then return null; end if;
select * into p from polls where id = new.poll_id;
if p.conversation_id is null then return null; end if;
if p.vote_mode <> 'votes' then
execute format('select count(*) from public.%I where poll_id = $1 and voter = $2', tg_table_name) into used using new.poll_id, new.voter;
if used = 1 then perform log_activity(p.conversation_id, 'poll', p.id, p.question, 'a donné ses notes'); end if;
return null;
end if;
select body into b from poll_answers where poll_id = new.poll_id and user_id = new.author and n = new.n;
perform log_activity(p.conversation_id, 'poll', p.id, p.question,
'a voté pour « ' || case when char_length(b) > 60 then left(b, 59) || '…' else coalesce(b, '?') end || ' »');
return null;
end $$;
revoke all on function public.activity_answer_vote() from public, anon, authenticated;
drop trigger if exists on_choice_vote_activity on public.poll_choice_votes;
create trigger on_choice_vote_activity after insert on public.poll_choice_votes
for each row execute function public.activity_answer_vote();

-- Choix modifiés (edit_poll) : chaque note suit sa réponse, retrouvée par son texte ; réponse retirée = notes effacées
drop trigger if exists on_poll_options_changed on public.polls;
drop function if exists public.reset_choice_votes();
create or replace function public.move_choice_votes()
returns trigger language plpgsql security definer set search_path = public as $$
declare kept jsonb;
begin
select jsonb_agg(to_jsonb(v)) into kept from poll_choice_votes v where poll_id = new.id;
if kept is null then return null; end if;
delete from poll_choice_votes where poll_id = new.id;
insert into poll_choice_votes (poll_id, voter, option, value)
select new.id, v.voter, array_position(new.options, old.options[v.option + 1]) - 1, v.value
from jsonb_populate_recordset(null::poll_choice_votes, kept) v
where array_position(new.options, old.options[v.option + 1]) is not null
on conflict do nothing;
return null;
end $$;
revoke all on function public.move_choice_votes() from public, anon, authenticated;
create trigger on_poll_options_changed after update of options on public.polls
for each row when (old.options is distinct from new.options) execute function public.move_choice_votes();

do $$ begin
alter publication supabase_realtime add table public.poll_choice_votes;
exception when duplicate_object then null;
end $$;
