-- =====================================================================
-- LePtiGrp - diagnostic « j'ai eu la notif mais le message n'apparaît pas »
-- LECTURE SEULE : ne crée ni ne modifie rien. À coller dans le SQL Editor de Supabase.
-- Change le début d'identifiant ci-dessous si besoin (compte qui a reçu la notif).
-- =====================================================================

-- 1) Les messages reçus ces 3 derniers jours, avec ce qui peut les cacher dans l'appli
with me as (select id from public.profiles where id::text like '6e7b30b7%' limit 1)
select x.created_at at time zone 'Europe/Paris' as quand,
       case when c.is_group then c.name else 'conv à deux' end as conv,
       p.display_name as auteur,
       x.kind, x.tool,
       case
         when x.deleted_at is not null then 'supprimé par ' || coalesce(d.display_name, '?')
         when x.kind = 'activity' and not (x.tool = any(coalesce(m.show_tools, pm.show_tools_default)))
           then 'activité masquée dans le chat (réglage Chat de l''outil)'
         when m.hidden_at is not null and x.created_at <= m.hidden_at then 'conv supprimée de ton côté après ce message'
         when x.ciphertext is not null and not exists (select 1 from public.conv_epochs e
               where e.conversation_id = x.conversation_id and e.epoch = x.epoch and e.keys ? me.id::text)
           then 'pas de clé pour toi (s''affiche « Message illisible »)'
         else 'visible'
       end as etat,
       x.id, x.conversation_id
  from me
  join public.members m on m.user_id = me.id
  join public.profiles pm on pm.id = me.id
  join public.conversations c on c.id = m.conversation_id
  join public.messages x on x.conversation_id = m.conversation_id
  left join public.profiles p on p.id = x.author_id
  left join public.profiles d on d.id = x.deleted_by
 where x.created_at > now() - interval '3 days' and x.author_id <> me.id
 order by x.created_at desc
 limit 50;

-- 2) Si rien n'apparaît ci-dessus pour le message en question : il a été effacé pour de bon.
--    Vérifie que deleted.sql est bien appliqué (sinon « Supprimer » efface le message sans laisser de trace) :
-- select position('deleted_at = now()' in pg_get_functiondef('public.delete_message(bigint)'::regprocedure)) > 0 as deleted_sql_ok;

-- 3) Derniers appels à la fonction push (gardés ~6 h) : code 200 + {"sent":..} = notif partie
-- select created, status_code, left(content, 200) from net._http_response order by created desc limit 20;
