-- =====================================================================
-- LePtiGrp - anniversaires (profil), affichés dans le calendrier des amis. Relançable sans risque.
-- À lancer après schema.sql (is_friend).
--
-- Table à part (et pas une colonne de profiles) : un profil est lisible par tous les membres de mes groupes,
-- un anniversaire seulement par mes amis, et seulement si j'ai coché « Visible par mes amis ».
-- Compte supprimé : la ligne part avec auth.users (on delete cascade).
-- =====================================================================
create table if not exists public.birthdays (
  user_id    uuid primary key default auth.uid() references auth.users on delete cascade,
  day        smallint not null,
  month      smallint not null,
  year       smallint,                          -- facultative : sans elle, l'âge n'est pas affiché
  visible    boolean not null default false     -- visible par mes amis
);
-- lien vers profiles : permet de lire le nom avec l'anniversaire
alter table public.birthdays drop constraint if exists birthdays_profile_fkey;
alter table public.birthdays add constraint birthdays_profile_fkey foreign key (user_id) references public.profiles on delete cascade;
-- date qui existe vraiment (29 février accepté sans année)
alter table public.birthdays drop constraint if exists birthdays_date_check;
alter table public.birthdays add constraint birthdays_date_check check (
  month between 1 and 12 and day between 1 and 31 and (year is null or year between 1900 and 2100)
  and make_date(coalesce(year, 2000)::int, month::int, day::int) is not null);

alter table public.birthdays enable row level security;
drop policy if exists "birthday mine" on public.birthdays;
create policy "birthday mine" on public.birthdays for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "birthday friends read" on public.birthdays;
create policy "birthday friends read" on public.birthdays for select to authenticated
  using (visible and public.is_friend(user_id));

revoke all on public.birthdays from anon;
grant select, insert, update, delete on public.birthdays to authenticated;
grant all on public.birthdays to service_role;
