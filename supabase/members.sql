-- LePtiGrp - arrivées / départs dans le chat + historique pour les nouveaux membres
-- À lancer après activity.sql (relançable sans risque).

-- ---------- Messages « X a ajouté Y », « Y a quitté le groupe », « X a exclu Y » ----------
-- Écrits par le serveur (kind = 'member'), en clair, dans les groupes seulement.
alter table public.messages drop constraint if exists messages_kind_check;
alter table public.messages add constraint messages_kind_check check (kind in ('msg', 'activity', 'member'));

-- Même version que dans activity.sql (les deux acceptent 'member')
create or replace function public.messages_require_e2ee()
returns trigger language plpgsql as $$
begin
  if new.kind in ('activity', 'member') then
    if coalesce(current_setting('leptigrp.activity', true), '') <> 'on' then
      raise exception 'Message d''activité réservé au serveur';
    end if;
    return new;
  end if;
  if new.ciphertext is null and new.poll_id is null then
    raise exception 'Les messages doivent être chiffrés : mets l''appli à jour';
  end if;
  return new;
end $$;

create or replace function public.log_member()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r members := coalesce(new, old);
  c conversations;
  actor uuid := auth.uid();
  who text; them text; line text;
begin
  select * into c from conversations where id = r.conversation_id;
  -- conv supprimée (groupe effacé, dernier membre parti) ou conv à deux : rien
  if c.id is null or not c.is_group then return null; end if;
  -- membres ajoutés à la création du groupe (même transaction) : rien
  if tg_op = 'INSERT' and c.created_at >= now() then return null; end if;
  select coalesce(display_name, '?') into them from profiles where id = r.user_id;
  select coalesce(display_name, '?') into who from profiles where id = actor;
  them := coalesce(them, '?'); who := coalesce(who, '?');
  line := case
    when tg_op = 'INSERT' and (actor is null or actor = r.user_id) then them || ' a rejoint le groupe'
    when tg_op = 'INSERT' then who || ' a ajouté ' || them
    when actor is null or actor = r.user_id then them || ' a quitté le groupe'
    else who || ' a exclu ' || them
  end;
  perform set_config('leptigrp.activity', 'on', true);
  insert into messages (conversation_id, author_id, content, kind, mentions, mention_all)
  values (c.id, actor, line, 'member', '{}', false);
  perform set_config('leptigrp.activity', '', true);
  return null;
end $$;
revoke all on function public.log_member() from public, anon, authenticated;
-- nom après on_member_gone : la conv vidée est déjà supprimée quand celui-ci passe
drop trigger if exists on_member_log on public.members;
create trigger on_member_log after insert or delete on public.members
  for each row execute function public.log_member();

-- ---------- Historique pour les nouveaux membres (réglage du groupe, admins, désactivé par défaut) ----------
-- Quand c'est activé, le téléphone d'un membre scelle les clés des anciennes epochs pour les nouveaux.
-- Le serveur ne voit toujours que des clés scellées. Une clé fausse ne permet rien : chaque message
-- est signé par son auteur, et un message qui ne s'ouvre pas avec la clé reste simplement verrouillé.
alter table public.conversations add column if not exists share_history boolean not null default true;

create or replace function public.set_share_history(conv uuid, on_ boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(public.my_role(conv), 'member') not in ('admin', 'super_admin') then raise exception 'Réservé aux admins'; end if;
  update conversations set share_history = on_ where id = conv and is_group;
end $$;
revoke all on function public.set_share_history(uuid, boolean) from public, anon;
grant execute on function public.set_share_history(uuid, boolean) to authenticated;

create table if not exists public.conv_key_shares (
  conversation_id uuid not null references public.conversations on delete cascade,
  epoch           int  not null,
  user_id         uuid not null references public.profiles on delete cascade,
  pk              text not null,   -- clé X25519 du destinataire
  k               text not null,   -- clé de l'epoch scellée pour lui (crypto_box_seal)
  created_by      uuid not null default auth.uid(),
  created_at      timestamptz not null default now(),
  primary key (conversation_id, epoch, user_id),
  foreign key (conversation_id, epoch) references public.conv_epochs on delete cascade
);
-- Plusieurs membres peuvent partager la même clé avec un nouveau (une copie chacun) : un membre malveillant qui
-- envoie une fausse clé en premier ne prive plus le nouveau de l'historique (le téléphone essaie chaque copie
-- et garde celle qui déchiffre vraiment les messages de l'epoch).
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'conv_key_shares_pkey'
                 and pg_get_constraintdef(oid) ilike '%created_by%') then
    alter table public.conv_key_shares drop constraint if exists conv_key_shares_pkey;
    alter table public.conv_key_shares add primary key (conversation_id, epoch, user_id, created_by);
  end if;
end $$;
alter table public.conv_key_shares enable row level security;
drop policy if exists "shares read" on public.conv_key_shares;
create policy "shares read" on public.conv_key_shares for select to authenticated using (public.is_member(conversation_id));
drop policy if exists "shares add" on public.conv_key_shares;
create policy "shares add" on public.conv_key_shares for insert to authenticated
  with check (created_by = auth.uid() and public.is_member(conversation_id)
              and exists (select 1 from conversations c where c.id = conversation_id and c.share_history)
              and exists (select 1 from members m where m.conversation_id = conv_key_shares.conversation_id and m.user_id = conv_key_shares.user_id));
revoke update, delete on public.conv_key_shares from authenticated;
grant select, insert on public.conv_key_shares to authenticated;
grant all on public.conv_key_shares to service_role;
