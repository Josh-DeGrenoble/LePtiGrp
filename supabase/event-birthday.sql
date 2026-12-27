-- LePtiGrp - événement annuel marqué « Anniversaire » (prend la couleur des anniversaires dans le calendrier).
-- À lancer après calendar.sql (relançable sans risque).
alter table public.events add column if not exists is_birthday boolean not null default false;
grant update (is_birthday) on public.events to authenticated;
