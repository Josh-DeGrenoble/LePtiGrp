-- LePtiGrp - date de groupe SUPPRIMÉE (choix de Jo, 28/12) : les dates passent par le Calendrier (calendar.sql).
-- Retire ce que l'ancienne version de ce fichier créait. Relançable.
drop function if exists public.set_group_event(uuid, date);
alter table public.conversations drop column if exists event_date;
