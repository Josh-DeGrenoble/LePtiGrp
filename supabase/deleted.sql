-- LePtiGrp - message supprimé = trace « Message supprimé » au lieu de disparaître
-- À lancer après e2ee.sql, media.sql, permissions.sql, cleanup.sql et reactions.sql (relançable).
--
-- Le message reste à sa place mais vidé : plus de texte (ni chiffré ni en clair), plus de photo,
-- plus de réactions ni d'épinglage. Seuls restent l'auteur, l'heure et qui l'a supprimé.
-- La photo éventuelle est effacée du stockage par la fonction push (event 'purge_file').

alter table public.messages add column if not exists deleted_at timestamptz;
alter table public.messages add column if not exists deleted_by uuid references public.profiles on delete set null;

alter table public.messages drop constraint if exists messages_content_check;
alter table public.messages add constraint messages_content_check check (
  (ciphertext is null and content is not null and length(content) between 1 and 4000)
  or (ciphertext is not null and content is null and epoch is not null and client_id is not null and length(ciphertext) <= 24000)
  or (deleted_at is not null and ciphertext is null and content is null)
);

create or replace function public.delete_message(msg bigint)
returns void language plpgsql security definer set search_path = public as $$
declare m messages; secret text;
begin
  select * into m from messages where id = msg;
  if not found or m.deleted_at is not null then return; end if;
  -- coalesce : un message sans auteur (NULL = moi vaut NULL) ne doit pas passer le contrôle (audit 10/12)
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
  -- photo : fichier media/<conv>/<client_id>
  if m.has_media and m.client_id is not null then
    select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
    if secret is not null then
      perform net.http_post(
        url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
        body := jsonb_build_object('event', 'purge_file', 'conv', m.conversation_id, 'file', m.client_id)
      );
    end if;
  end if;
end $$;
revoke all on function public.delete_message(bigint) from public, anon;
grant execute on function public.delete_message(bigint) to authenticated;
