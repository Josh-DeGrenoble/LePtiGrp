-- LePtiGrp - SUPPRIMER LES COMPTES DE TEST de seed.sql (…@test.leptigrp, mot de passe test1234)
-- À lancer si check.sql signale « comptes de test présents ». IRRÉVERSIBLE pour ces comptes seulement.
-- 1. Voir d'abord lesquels existent :
select id, email, created_at from auth.users where email like '%@test.leptigrp' order by email;

-- 2. Les supprimer avec leurs convs de test (les convs où un compte de test est membre)
do $$
declare ids uuid[];
begin
  select coalesce(array_agg(id), '{}') into ids from auth.users where email like '%@test.leptigrp';
  if cardinality(ids) = 0 then raise notice 'Aucun compte de test.'; return; end if;
  delete from public.conversations c where exists (
    select 1 from public.members m where m.conversation_id = c.id and m.user_id = any(ids));
  delete from auth.users where id = any(ids);
  delete from public.profiles where id = any(ids);
  raise notice '% compte(s) de test supprimé(s).', cardinality(ids);
end $$;
