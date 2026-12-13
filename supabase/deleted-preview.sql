-- =====================================================================
-- LePtiGrp - message supprimé : aperçu sur l'accueil + notification effacée. Relançable sans risque.
-- À lancer APRÈS activity.sql, snap.sql et security2.sql (à relancer si activity.sql est relancé).
--   1. my_conversations() renvoie aussi last_deleted / last_media_kind : l'accueil affiche
--      « Message supprimé » / « Photo supprimée ».
--      + members : nombre de membres (remplace l'appel séparé à conv_sizes())
--   2. delete_message() prévient la fonction push (event 'deleted') : la notif déjà affichée
--      chez les autres remplace le texte par « Message supprimé » (fonction push à redéployer).
-- =====================================================================

-- ---------- 1. Liste des convs ----------
alter table public.messages add column if not exists tool_new boolean not null default false;  -- tool-created.sql
drop function if exists public.my_conversations();
create function public.my_conversations()
returns table (
  id uuid, is_group boolean, name text, avatar_url text, other_user_id uuid,
  is_favorite boolean, notify_all boolean, notify_mentions boolean, notify_pins boolean,
  last_message_at timestamptz, last_content text, last_author text, unread int,
  last_ciphertext text, last_epoch int, last_author_id uuid, last_client_id uuid,
  show_tools text[], notify_tools text[], last_kind text,
  last_deleted boolean, last_media_kind text, members int)
language sql stable security definer set search_path = public as $$
  select c.id, c.is_group,
         case when c.is_group then c.name else op.display_name end,
         case when c.is_group then c.avatar_url else op.avatar_url end,
         op.id,
         m.is_favorite, m.notify_all, m.notify_mentions, m.notify_pins,
         c.last_message_at, lm.content, la.display_name,
         (select count(*)::int from messages x where x.conversation_id = c.id
             and x.created_at > m.last_read_at and x.author_id <> auth.uid()
             and (x.kind = 'msg' or x.tool = any(sa.v) or x.tool_new)),
         lm.ciphertext, lm.epoch, lm.author_id, lm.client_id,
         m.show_tools, m.notify_tools, lm.kind,
         lm.deleted_at is not null, lm.media_kind,
         (select count(*)::int from members y where y.conversation_id = c.id)
    from members m
    join conversations c on c.id = m.conversation_id
    join profiles me on me.id = m.user_id
    cross join lateral (select coalesce(m.show_tools, me.show_tools_default) as v) sa
    left join lateral (
      select p.* from members o join profiles p on p.id = o.user_id
       where not c.is_group and o.conversation_id = c.id and o.user_id <> auth.uid() limit 1) op on true
    left join lateral (
      select * from messages x where x.conversation_id = c.id
         and (m.hidden_at is null or x.created_at > m.hidden_at)
         and (x.kind in ('msg', 'member') or x.tool = any(sa.v) or x.tool_new)
       order by x.created_at desc limit 1) lm on true
    left join profiles la on la.id = lm.author_id
   where m.user_id = auth.uid()
     and (m.hidden_at is null or c.last_message_at > m.hidden_at)
   order by m.is_favorite desc, c.last_message_at desc;
$$;
revoke all on function public.my_conversations() from public, anon;
grant execute on function public.my_conversations() to authenticated;

-- ---------- 2. Supprimer un message (même version que security2.sql) ----------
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
