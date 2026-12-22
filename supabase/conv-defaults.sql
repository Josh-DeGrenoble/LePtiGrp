-- =====================================================================
-- LePtiGrp - réglages par défaut d'une conversation (11/12)
--   « Notifs des outils » : activées pour les 5 (plus de modifs dans le chat : tool-quiet.sql).
--   « Les nouveaux voient les anciens messages » coché à la création d'un groupe.
-- Relançable. À lancer après activity.sql, calendar.sql, santa.sql et members.sql.
-- =====================================================================

-- 1. Notifs : les 5 outils (déjà le cas, on s'assure que santa/event y sont)
alter table public.profiles alter column notify_tools_default set default '{list,poll,ledger,event,santa}';

-- 2. Nouveaux groupes : historique partagé avec les nouveaux membres (les groupes existants ne changent pas)
alter table public.conversations alter column share_history set default true;
