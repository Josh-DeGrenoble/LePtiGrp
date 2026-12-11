-- =====================================================================
-- LePtiGrp - messages programmés (appui long sur Envoyer). Relançable sans risque.
-- Prérequis : schema.sql, permissions.sql, e2ee.sql, push.sql, security2.sql, extension pg_cron activée.
--
-- Le message est CHIFFRÉ PAR LE TÉLÉPHONE au moment où on le programme (le serveur ne voit jamais le texte).
-- Chaque minute, pg_cron recopie les messages arrivés à échéance dans « messages » : ils partent donc
-- même si le téléphone est éteint ou l'appli fermée, et les notifs suivent le chemin habituel.
-- Limite : chiffré avec la clé du moment. Quelqu'un qui rejoint le groupe entre-temps ne pourra pas le lire
-- (sauf historique partagé) ; quelqu'un qui part ne le reçoit pas (il n'est plus membre).
-- =====================================================================

create table if not exists public.scheduled_messages (
  id              bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations on delete cascade,
  author_id       uuid not null default auth.uid() references public.profiles on delete cascade,
  send_at         timestamptz not null,
  client_id       uuid not null unique,
  epoch           int  not null,
  ciphertext      text not null check (length(ciphertext) <= 24000),
  mentions        uuid[] not null default '{}',
  mention_all     boolean not null default false,
  created_at      timestamptz not null default now()
);
create index if not exists scheduled_messages_due on public.scheduled_messages (send_at);

alter table public.scheduled_messages enable row level security;
drop policy if exists "scheduled read" on public.scheduled_messages;
create policy "scheduled read" on public.scheduled_messages for select to authenticated
  using (author_id = auth.uid());
drop policy if exists "scheduled add" on public.scheduled_messages;
create policy "scheduled add" on public.scheduled_messages for insert to authenticated
  with check (author_id = auth.uid() and public.can(conversation_id, 'write')
              and (not mention_all or public.can(conversation_id, 'mention_all'))
              and send_at > now() and send_at < now() + interval '1 year');
drop policy if exists "scheduled change" on public.scheduled_messages;
create policy "scheduled change" on public.scheduled_messages for update to authenticated
  using (author_id = auth.uid()) with check (author_id = auth.uid() and send_at < now() + interval '1 year');
drop policy if exists "scheduled delete" on public.scheduled_messages;
create policy "scheduled delete" on public.scheduled_messages for delete to authenticated
  using (author_id = auth.uid());
revoke all on public.scheduled_messages from anon, authenticated;
grant select, insert, delete on public.scheduled_messages to authenticated;
grant update (send_at) on public.scheduled_messages to authenticated;  -- changer l'heure ou « envoyer maintenant »
grant select, insert, update, delete on public.scheduled_messages to service_role;

-- Chaque minute : envoie ce qui est dû. L'auteur doit encore avoir un compte et le droit d'écrire.
create or replace function public.send_scheduled_messages()
returns void language plpgsql security definer set search_path = public as $$
declare r scheduled_messages;
begin
  for r in select * from scheduled_messages where send_at <= now() order by send_at, id for update skip locked loop
    begin
      -- droits vérifiés « au nom de » l'auteur (can() lit auth.uid())
      perform set_config('request.jwt.claim.sub', r.author_id::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', r.author_id, 'role', 'authenticated')::text, true);
      if exists (select 1 from auth.users where id = r.author_id) and public.can(r.conversation_id, 'write') then
        insert into messages (conversation_id, author_id, client_id, epoch, ciphertext, content, mentions, mention_all)
        values (r.conversation_id, r.author_id, r.client_id, r.epoch, r.ciphertext, null, r.mentions,
                r.mention_all and public.can(r.conversation_id, 'mention_all'))
        on conflict (client_id) do nothing;
      end if;
      delete from scheduled_messages where id = r.id;
    exception when others then
      -- un message refusé ne bloque pas les autres ; on le garde 1 jour pour pouvoir comprendre, puis ménage
      if r.send_at < now() - interval '1 day' then delete from scheduled_messages where id = r.id; end if;
    end;
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
revoke execute on function public.send_scheduled_messages() from public, anon, authenticated;

select cron.unschedule('send-scheduled') where exists (select 1 from cron.job where jobname = 'send-scheduled');
select cron.schedule('send-scheduled', '* * * * *', 'select public.send_scheduled_messages()');
