-- =====================================================================
-- LePtiGrp - annuler un message en cours d'envoi. Relançable sans risque.
-- À lancer après deleted-preview.sql. Fonction push à redéployer (event 'cancelled').
--
-- Cas rare : on appuie sur « Annuler » pendant que le message part, et il arrive quand même au serveur.
-- Le téléphone appelle alors cancel_message(client_id) : le message est EFFACÉ pour de bon (pas de
-- « Message supprimé »), sa photo / vidéo / son fichier aussi, et la ligne de la notif déjà reçue par
-- les autres est retirée. Seulement ses propres messages, envoyés il y a moins de 10 minutes.
-- (Un message encore dans la file du téléphone, jamais parti, est simplement retiré de la file.)
-- =====================================================================

create or replace function public.cancel_message(cid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m messages; secret text;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  select * into m from messages where client_id = cid and author_id = auth.uid() and kind = 'msg';
  if not found then return; end if;
  if m.created_at < now() - interval '10 minutes' then raise exception 'Trop tard pour annuler : supprime le message'; end if;
  delete from messages where id = m.id;   -- réactions et vus partent avec (on delete cascade)
  -- l'accueil des autres : la conv redescend à son vrai dernier message
  update conversations c set last_message_at = coalesce(
      (select max(x.created_at) from messages x where x.conversation_id = c.id), c.created_at)
   where c.id = m.conversation_id and c.last_message_at <= m.created_at;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret';
  if secret is not null then
    if m.has_media then
      perform net.http_post(
        url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
        body := jsonb_build_object('event', 'purge_file', 'conv', m.conversation_id, 'file', m.client_id)
      );
    end if;
    -- le message n'existe plus : la fonction push reçoit tout ce qu'il lui faut
    perform net.http_post(
      url := 'https://jsxwhyhriyeizlnmiknf.supabase.co/functions/v1/push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
      body := jsonb_build_object('event', 'cancelled', 'message_id', m.id, 'conv', m.conversation_id,
                                 'actor', m.author_id, 'at', m.created_at)
    );
  end if;
end $$;
revoke all on function public.cancel_message(uuid) from public, anon;
grant execute on function public.cancel_message(uuid) to authenticated;
