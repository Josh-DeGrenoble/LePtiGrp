-- =====================================================================
-- LePtiGrp - réglages par défaut d'une conversation (11/12)
--   « Modifs des outils » : Chat activé pour Comptes, Calendrier, Père Noël secret
--                           (pas Pense-bêtes ni Sondages) ; Notif activée pour les 5.
--   « Les nouveaux voient les anciens messages » coché à la création d'un groupe.
-- Relançable. À lancer après activity.sql, calendar.sql, santa.sql et members.sql.
-- =====================================================================

-- 1. Outils affichés dans le chat (défaut du profil, utilisé quand la conv n'a pas de réglage perso)
alter table public.profiles alter column show_tools_default set default '{ledger,event,santa}';
-- Profils restés sur l'ancien défaut (rien d'affiché) : passés au nouveau défaut.
update public.profiles set show_tools_default = '{ledger,event,santa}' where show_tools_default = '{}';

-- 2. Notifs : les 5 outils (déjà le cas, on s'assure que santa/event y sont)
alter table public.profiles alter column notify_tools_default set default '{list,poll,ledger,event,santa}';

-- 3. Nouveaux groupes : historique partagé avec les nouveaux membres (les groupes existants ne changent pas)
alter table public.conversations alter column share_history set default true;
