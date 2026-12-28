-- =====================================================================
-- LePtiGrp - correctifs de sécurité (audit du 10/12). Relançable sans risque.
-- À lancer APRÈS security.sql (lui-même lancé en dernier), et à relancer si deleted.sql,
-- schema.sql ou media.sql sont relancés.
-- Prérequis : schema.sql, e2ee.sql, push.sql, media.sql, activity.sql, deleted.sql, security.sql.
-- =====================================================================

-- ---------- 1. Messages écrits par l'appli : heure du serveur, pas de fausse « suppression » ----------
-- Avant : l'appli (ou un script avec la clé publique) choisissait created_at, deleted_at/deleted_by,
-- tool/tool_id/activity_keys. Un message daté de 2099 restait en tête de la liste pour tout le groupe,
-- un message « antidaté » se glissait dans l'historique, un faux « Message supprimé par Léa » était possible.
-- Carte de sondage (seul message en clair autorisé) : son texte est celui du sondage, pas un texte libre.
create or replace function public.messages_client_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare q text;
begin
  if new.kind is distinct from 'msg' then return new; end if;  -- activité / arrivées : écrits par le serveur
  -- jsonb_populate_record ignore les colonnes absentes (fichier SQL pas encore lancé)
  new := jsonb_populate_record(new, jsonb_build_object(
    'created_at', now(), 'deleted_at', null, 'deleted_by', null,
    'tool', null, 'tool_id', null, 'tool_name', null, 'activity_keys', null, 'tool_new', false, 'media_expired_at', null));
  if new.poll_id is not null and new.ciphertext is null then
    select question into q from polls where id = new.poll_id;
    new.content := left('📊 Sondage : ' || coalesce(q, '?'), 4000);
  end if;
  return new;
end $$;
revoke all on function public.messages_client_guard() from public, anon, authenticated;
drop trigger if exists messages_client_guard on public.messages;
create trigger messages_client_guard before insert on public.messages
  for each row execute function public.messages_client_guard();

-- ---------- 2. Supprimer un message : plus de trou avec les messages sans auteur ----------
-- Avant : « NULL = moi » vaut NULL, et « if not (NULL or false) » ne lève pas d'erreur : n'importe quel compte
-- pouvait vider un message sans auteur (« X a rejoint le groupe »…) de n'importe quelle conv, rien qu'avec son numéro.
create or replace function public.delete_message(msg bigint)
returns void language plpgsql security definer set search_path = public as $$
declare m messages; secret text;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  select * into m from messages where id = msg;
  if not found or m.deleted_at is not null then return; end if;
  if not (coalesce(m.author_id = auth.uid(), false) or coalesce(public.can(m.conversation_id, 'delete_others'), false)) then
    raise exception 'Tu ne peux supprimer que tes messages';
  end if;
  -- un message épinglé est d'abord désépinglé (sans passer par « update of pinned_at » s'il ne l'était pas : pas de notif)
  if m.pinned_at is not null then
    update messages set pinned_at = null, pinned_until = null, pinned_by = null where id = msg;
  end if;
  update messages set content = null, ciphertext = null, has_media = false, mentions = '{}', mention_all = false,
         poll_id = null, deleted_at = now(), deleted_by = auth.uid()
   where id = msg;
  delete from message_reactions where message_id = msg;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is not null then
    -- photo : fichier media/<conv>/<client_id>
    if m.has_media and m.client_id is not null then
      perform net.http_post(
        url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
        body := jsonb_build_object('event', 'purge_file', 'conv', m.conversation_id, 'file', m.client_id)
      );
    end if;
    -- notif déjà reçue par les autres : son texte est remplacé par « Message supprimé » (deleted-preview.sql)
    perform net.http_post(
      url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
      body := jsonb_build_object('event', 'deleted', 'message_id', msg)
    );
  end if;
end $$;
revoke all on function public.delete_message(bigint) from public, anon;
grant execute on function public.delete_message(bigint) to authenticated;

-- ---------- 3. Quitter une conv : seulement une conv dont on est membre ----------
-- Avant : appelable sur n'importe quelle conv (même sans compte) : promotion du plus ancien membre en super admin.
create or replace function public.leave_conversation(conv uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from members where conversation_id = conv and user_id = auth.uid()) then return; end if;
  delete from members where conversation_id = conv and user_id = auth.uid();
  if not exists (select 1 from members where conversation_id = conv) then
    delete from conversations where id = conv;
  elsif not exists (select 1 from members where conversation_id = conv and role = 'super_admin') then
    -- on promeut le plus ancien membre
    update members set role = 'super_admin'
     where (conversation_id, user_id) = (
       select conversation_id, user_id from members where conversation_id = conv
        order by joined_at limit 1);
  end if;
end $$;
revoke all on function public.leave_conversation(uuid) from public, anon;
grant execute on function public.leave_conversation(uuid) to authenticated;

-- ---------- 4. Photos de profil / de groupe : seulement les formats de l'appli ----------
-- Avant : avatar_url acceptait n'importe quelle adresse. Une image hébergée ailleurs (« https://pirate/x.png »)
-- était chargée par tous ceux qui voient le profil : leur adresse IP et l'heure partaient chez ce site (pistage).
-- Formats acceptés : emoji:<logo>:#couleur, ou une photo du bucket « avatars » de ce projet.
create or replace function public.valid_avatar(u text)
returns boolean language sql immutable as $$
  select u is null
      or u ~ '^emoji:[^:]{1,16}:#[0-9a-fA-F]{3,8}$'
      or u ~ '^https://jsxwhyhriyeizlnmiknf\.supabase\.co/storage/v1/object/public/avatars/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$'
$$;

-- Nom affiché : 40 caractères max, sans caractères de contrôle (retours à la ligne, inversion du sens du texte…)
create or replace function public.profile_guard()
returns trigger language plpgsql as $$
begin
  new.display_name := left(trim(regexp_replace(new.display_name, '[[:cntrl:]‎‏‪-‮⁦-⁩]', '', 'g')), 40);
  if new.display_name = '' then raise exception 'Nom vide'; end if;
  if not public.valid_avatar(new.avatar_url) then raise exception 'Photo de profil invalide'; end if;
  return new;
end $$;
revoke all on function public.profile_guard() from public, anon, authenticated;
drop trigger if exists profile_guard on public.profiles;
create trigger profile_guard before insert or update of display_name, avatar_url on public.profiles
  for each row execute function public.profile_guard();

create or replace function public.conv_avatar_guard()
returns trigger language plpgsql as $$
begin
  if not public.valid_avatar(new.avatar_url) then raise exception 'Photo du groupe invalide'; end if;
  if new.name is not null then new.name := left(trim(regexp_replace(new.name, '[[:cntrl:]]', '', 'g')), 40); end if;
  return new;
end $$;
revoke all on function public.conv_avatar_guard() from public, anon, authenticated;
drop trigger if exists zz_conv_avatar_guard on public.conversations;
-- nom en « z » : passe après on_group_avatar (logo par défaut d'un nouveau groupe)
create trigger zz_conv_avatar_guard before insert or update of avatar_url, name on public.conversations
  for each row execute function public.conv_avatar_guard();

-- Valeurs déjà enregistrées hors format : remplacées par un logo au hasard
alter table public.profiles disable trigger profile_guard;
update public.profiles set avatar_url = public.random_avatar() where not public.valid_avatar(avatar_url);
alter table public.profiles enable trigger profile_guard;
update public.conversations set avatar_url = case when is_group then public.random_avatar() end
 where not public.valid_avatar(avatar_url);

-- ---------- 5. Notifications : seulement vers les vrais services push ----------
-- Avant : l'adresse d'un « appareil » était libre. La fonction push envoyait alors des requêtes vers n'importe
-- quelle adresse choisie (y compris internes), et le bouton « Tester » renvoyait le début de la réponse (SSRF).
-- NOT VALID : les abonnements existants ne sont pas bloqués (la fonction push ignore ceux hors liste).
alter table public.push_subscriptions drop constraint if exists push_endpoint_check;
alter table public.push_subscriptions add constraint push_endpoint_check check (
  char_length(endpoint) <= 1000 and char_length(p256dh) <= 200 and char_length(auth) <= 100 and
  endpoint ~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/'
) not valid;

-- ---------- 6. Bucket « media » : seulement des fichiers chiffrés ----------
-- Avant : n'importe quel type de fichier (page HTML, etc.) pouvait y être déposé par un membre.
update storage.buckets set allowed_mime_types = array['application/octet-stream'] where id = 'media';

-- ---------- 7. Aucune fonction appelable sans être connecté ----------
-- Par défaut, Postgres (PUBLIC) et Supabase (anon) donnent le droit d'appeler toutes les fonctions avec la seule
-- clé publique de l'appli, sans compte. On le retire partout, en gardant les droits des comptes connectés
-- (authenticated) et de la fonction push (service_role). Les fonctions des extensions ne sont pas touchées.
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind in ('f', 'p')
       and p.proname not in ('widget_events', 'widget_lists', 'widget_check')  -- widget.sql : appelées par les widgets Android avec leur propre jeton
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    if has_function_privilege('authenticated', f, 'EXECUTE') then execute format('grant execute on function %s to authenticated', f); end if;
    if has_function_privilege('service_role', f, 'EXECUTE') then execute format('grant execute on function %s to service_role', f); end if;
    execute format('revoke execute on function %s from public, anon', f);
  end loop;
end $$;
-- Fonctions créées plus tard : pas d'accès sans compte non plus
alter default privileges in schema public revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon;
-- Même chose pour les tables : sans compte, aucun accès (les règles RLS les protégeaient déjà)
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
