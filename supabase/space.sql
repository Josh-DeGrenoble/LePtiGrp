-- =====================================================================
-- LePtiGrp - qu'est-ce qui prend de la place ? (LECTURE SEULE, ne modifie rien)
-- Coller tout le fichier dans le SQL Editor de Supabase puis Run : un seul tableau.
-- Colonnes : section, élément, nb (lignes ou fichiers), taille, % de la limite (base 500 Mo / stockage 1 Go), détail.
-- Sections :
--   1 Total         base + fichiers vs limites du plan gratuit
--   2 Schéma        place par schéma (public = l'appli ; auth, storage, cron, net = Supabase)
--   3 Table         30 plus grosses tables, tous schémas (détail : données / index / toast)
--   4 Bucket        fichiers par bucket
--   5 Fichiers/conv photos & vidéos (bucket media) par conversation
--   6 Fichiers/user fichiers par personne qui les a envoyés
--   7 Gros fichier  20 plus gros fichiers
--   8 Messages/conv place des messages (texte chiffré) par conversation
--   9 Messages/user place des messages par auteur
-- =====================================================================
with
lim as (select 500::numeric * 1024 * 1024 as db, 1024::numeric * 1024 * 1024 as st),
obj as (
  select o.bucket_id, o.name, o.owner, o.created_at,
         coalesce((o.metadata->>'size')::bigint, 0) as size,
         (storage.foldername(o.name))[1] as folder
  from storage.objects o
),
conv_name as (
  select c.id,
         coalesce(nullif(c.name, ''),
                  'À deux : ' || (select string_agg(p.display_name, ' / ' order by p.display_name)
                                  from public.members m join public.profiles p on p.id = m.user_id
                                  where m.conversation_id = c.id)) as label
  from public.conversations c
),
tbl as (
  select n.nspname as sch, c.relname as rel, c.oid,
         pg_total_relation_size(c.oid) as total,
         pg_relation_size(c.oid) as data,
         pg_indexes_size(c.oid) as idx,
         coalesce(pg_total_relation_size(nullif(c.reltoastrelid, 0)), 0) as toast,
         greatest(c.reltuples, 0)::bigint as est_rows
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'm') and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg_toast%'
),
rows as (
  -- 1. Total
  select 1 as s, 'Total' as section, 'Base de données' as item, null::bigint as nb,
         pg_database_size(current_database()) as bytes,
         round(100 * pg_database_size(current_database()) / (select db from lim), 1) as pct,
         'limite 500 Mo' as detail
  union all
  select 1, 'Total', 'Fichiers (stockage)', (select count(*) from obj), (select coalesce(sum(size), 0) from obj),
         round(100 * (select coalesce(sum(size), 0) from obj) / (select st from lim), 1), 'limite 1 Go'
  union all
  -- 2. Par schéma
  select 2, 'Schéma', sch, count(*), sum(total), round(100 * sum(total) / (select db from lim), 1), 'tables + index'
  from tbl group by sch
  union all
  -- 3. Plus grosses tables
  select * from (
    select 3, 'Table', sch || '.' || rel, est_rows, total, round(100 * total / (select db from lim), 1),
           'données ' || pg_size_pretty(data) || ' · index ' || pg_size_pretty(idx) || ' · toast ' || pg_size_pretty(toast)
    from tbl order by total desc limit 30
  ) t
  union all
  -- 4. Par bucket
  select 4, 'Bucket', bucket_id, count(*), sum(size), round(100 * sum(size) / (select st from lim), 1),
         'moyenne ' || pg_size_pretty(avg(size)::bigint) || ' · dernier ' || to_char(max(created_at), 'DD/MM/YYYY')
  from obj group by bucket_id
  union all
  -- 5. Photos / vidéos par conversation (bucket media : chemin conv/fichier)
  select * from (
    select 5, 'Fichiers/conv', coalesce(cn.label, 'Conv supprimée ' || left(o.folder, 8)), count(*), sum(o.size),
           round(100 * sum(o.size) / (select st from lim), 1), 'bucket media'
    from obj o left join conv_name cn on cn.id::text = o.folder
    where o.bucket_id = 'media'
    group by 3 order by 5 desc limit 30
  ) f
  union all
  -- 6. Fichiers par personne (tous buckets)
  select * from (
    select 6, 'Fichiers/user', coalesce(p.display_name, 'Inconnu / compte supprimé'), count(*), sum(o.size),
           round(100 * sum(o.size) / (select st from lim), 1),
           string_agg(distinct o.bucket_id, ', ')
    from obj o left join public.profiles p on p.id = o.owner
    group by 3 order by 5 desc limit 30
  ) u
  union all
  -- 7. Plus gros fichiers
  select * from (
    select 7, 'Gros fichier', o.bucket_id || '/' || o.name, null::bigint, o.size,
           round(100 * o.size / (select st from lim), 2),
           coalesce(p.display_name, '?') || ' · ' || to_char(o.created_at, 'DD/MM/YYYY')
             || coalesce(' · ' || cn.label, '')
    from obj o left join public.profiles p on p.id = o.owner left join conv_name cn on cn.id::text = o.folder
    order by o.size desc limit 20
  ) g
  union all
  -- 8. Messages par conversation (taille réelle des lignes)
  select * from (
    select 8, 'Messages/conv', coalesce(cn.label, '?'), count(*), sum(pg_column_size(m.*))::bigint,
           round(100 * sum(pg_column_size(m.*)) / (select db from lim), 2),
           'du ' || to_char(min(m.created_at), 'DD/MM/YY') || ' au ' || to_char(max(m.created_at), 'DD/MM/YY')
    from public.messages m left join conv_name cn on cn.id = m.conversation_id
    group by 3 order by 5 desc limit 30
  ) mc
  union all
  -- 9. Messages par auteur
  select * from (
    select 9, 'Messages/user', coalesce(p.display_name, 'Système / supprimé'), count(*), sum(pg_column_size(m.*))::bigint,
           round(100 * sum(pg_column_size(m.*)) / (select db from lim), 2), null
    from public.messages m left join public.profiles p on p.id = m.author_id
    group by 3 order by 5 desc limit 30
  ) mu
)
select section, item as "élément", nb, pg_size_pretty(bytes) as taille, pct as "% limite", detail as "détail"
from rows
order by s, bytes desc nulls last;

-- ---------------------------------------------------------------------
-- Pistes de ménage (NE PAS lancer à l'aveugle : à décommenter une par une si une table ressort en tête)
-- Historique des tâches pg_cron (grossit toutes les minutes) :
--   delete from cron.job_run_details where end_time < now() - interval '7 days';
-- Réponses HTTP de pg_net (appels à la fonction push) :
--   delete from net._http_response where created < now() - interval '1 day';
-- Après un gros delete, la place n'est rendue qu'après : vacuum full <table>;  (verrouille la table, quelques secondes)
-- ---------------------------------------------------------------------
