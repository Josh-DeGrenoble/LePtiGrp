-- =====================================================================
-- LePtiGrp - notifications : répondre / marquer comme lu depuis la notif, réactions, nombre de non-lus.
-- Relançable sans risque. À lancer après deleted-preview.sql. Fonction push à redéployer.
-- =====================================================================

-- ---------- 1. Réaction à un message : notif à son auteur (la fonction push attend 3 s et relit la réaction) ----------
create or replace function public.notify_reaction()
returns trigger language plpgsql security definer set search_path = public as $$
declare secret text;
begin
  if tg_op = 'UPDATE' and new.emoji is not distinct from old.emoji then return new; end if;
  if exists (select 1 from messages where id = new.message_id and author_id = new.user_id) then return new; end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is null then return new; end if;
  perform net.http_post(
    url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
    body := jsonb_build_object('event', 'reaction', 'message_id', new.message_id, 'actor', new.user_id, 'emoji', new.emoji),
    timeout_milliseconds := 15000
  );
  return new;
end $$;
revoke all on function public.notify_reaction() from public, anon, authenticated;
drop trigger if exists on_reaction_push on public.message_reactions;
create trigger on_reaction_push after insert or update of emoji on public.message_reactions
  for each row execute function public.notify_reaction();

-- ---------- 2. Nombre de messages non lus par compte (pastille de l'icône), même calcul que my_conversations ----------
create or replace function public.unread_counts(uids uuid[])
returns table (user_id uuid, n int) language sql stable security definer set search_path = public as $$
  select m.user_id, count(x.id)::int
    from members m
    join profiles p on p.id = m.user_id
    left join messages x on x.conversation_id = m.conversation_id
         and x.created_at > m.last_read_at and x.author_id <> m.user_id
         and (m.hidden_at is null or x.created_at > m.hidden_at)
         and (x.kind = 'msg' or x.tool = any(coalesce(m.show_tools, p.show_tools_default)) or x.tool_new)
   where m.user_id = any(uids)
   group by m.user_id;
$$;
revoke all on function public.unread_counts(uuid[]) from public, anon, authenticated;
grant execute on function public.unread_counts(uuid[]) to service_role;

-- ---------- 3. Lu depuis la notif (jamais en arrière) ----------
create or replace function public.notif_read(uid uuid, conv uuid, upto timestamptz)
returns void language sql security definer set search_path = public as $$
  update members set last_read_at = upto where user_id = uid and conversation_id = conv and last_read_at < upto;
$$;
revoke all on function public.notif_read(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.notif_read(uuid, uuid, timestamptz) to service_role;

-- ---------- 4. Réponse écrite dans la notif : message déjà chiffré et signé par le téléphone ----------
-- Appelée par la fonction push seulement, après vérification du ticket de la notif (qui répond, dans quelle conv).
-- 'ok' : enregistré (ou déjà là) · 'epoch' : la clé de la conv a changé, l'appli doit l'envoyer · 'denied' : pas le droit
create or replace function public.notif_reply(uid uuid, conv uuid, ep int, cid uuid, ct text, upto timestamptz)
returns text language plpgsql security definer set search_path = public as $$
declare last conv_epochs;
begin
  if exists (select 1 from messages where client_id = cid) then
    return case when exists (select 1 from messages where client_id = cid and author_id = uid and conversation_id = conv) then 'ok' else 'denied' end;
  end if;
  -- droits et limite de débit vérifiés « au nom de » la personne (can() et rate_limit() lisent auth.uid())
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  if not exists (select 1 from auth.users where id = uid)
     or not exists (select 1 from members where conversation_id = conv and user_id = uid)
     or not coalesce(public.can(conv, 'write'), false) then return 'denied'; end if;
  -- même règle que l'appli (sendEpoch) : dernière clé de la conv, scellée exactement pour les membres actuels
  select * into last from conv_epochs where conversation_id = conv order by epoch desc limit 1;
  if last.epoch is distinct from ep then return 'epoch'; end if;
  if exists (
    select 1 from (
      select m.user_id::text as u, k.box_pk from members m
        join lateral (select box_pk from user_keys where user_id = m.user_id order by created_at desc limit 1) k on true
       where m.conversation_id = conv) w
    full join jsonb_each(last.keys) e on e.key = w.u
    where w.u is null or e.key is null or e.value->>'pk' is distinct from w.box_pk
  ) then return 'epoch'; end if;
  insert into messages (conversation_id, author_id, client_id, epoch, ciphertext, content, mentions, mention_all)
  values (conv, uid, cid, ep, ct, null, '{}', false)
  on conflict (client_id) do nothing;
  perform public.notif_read(uid, conv, upto);
  return 'ok';
end $$;
revoke all on function public.notif_reply(uuid, uuid, int, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.notif_reply(uuid, uuid, int, uuid, text, timestamptz) to service_role;
