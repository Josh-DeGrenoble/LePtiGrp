-- =====================================================================
-- LePtiGrp - IBAN pour se faire rembourser dans les Comptes. Relançable sans risque.
-- À lancer après tools.sql et e2ee.sql (n'importe quand ensuite, rien à relancer après).
--
-- Chiffré de bout en bout : le serveur ne voit JAMAIS un IBAN en clair.
--   bank_accounts : mon IBAN scellé pour MA clé publique (crypto_box_seal), lisible par moi seul.
--   ledger_ibans  : une copie par destinataire, scellée pour SA clé publique et signée par moi (Ed25519),
--                   seulement dans les Comptes où j'ai activé « Afficher mon IBAN ».
--                   La ligne destinataire = moi sert d'interrupteur (et à afficher le mien).
--   Un destinataire qui quitte les Comptes / la conv ne peut plus lire sa ligne (RLS).
-- Compte supprimé : tout part avec auth.users (on delete cascade).
-- =====================================================================

create table if not exists public.bank_accounts (
  user_id    uuid primary key default auth.uid() references auth.users on delete cascade,
  box        text not null check (char_length(box) between 40 and 1000),
  updated_at timestamptz not null default now()
);
alter table public.bank_accounts enable row level security;
drop policy if exists "bank own" on public.bank_accounts;
create policy "bank own" on public.bank_accounts for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- u fait-il partie de ces Comptes ? (participants, ou membre de la conv liée)
create or replace function public.ledger_has(l uuid, u uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select case when conversation_id is null then u = any(participants)
                               else exists (select 1 from members m where m.conversation_id = ledgers.conversation_id and m.user_id = u) end
                   from ledgers where id = l), false)
$$;

create table if not exists public.ledger_ibans (
  ledger_id    uuid not null references public.ledgers on delete cascade,
  owner_id     uuid not null default auth.uid() references auth.users on delete cascade,
  recipient_id uuid not null references auth.users on delete cascade,
  pk           text not null check (char_length(pk) <= 100),   -- clé publique du destinataire utilisée
  box          text not null check (char_length(box) between 40 and 1500),
  sealed_at    timestamptz not null default now(),
  primary key (ledger_id, owner_id, recipient_id)
);
create index if not exists ledger_ibans_recipient_idx on public.ledger_ibans (recipient_id, ledger_id);
alter table public.ledger_ibans enable row level security;
drop policy if exists "ibans read" on public.ledger_ibans;
create policy "ibans read" on public.ledger_ibans for select to authenticated
  using ((recipient_id = auth.uid() or owner_id = auth.uid()) and public.can_access_ledger(ledger_id));
drop policy if exists "ibans write" on public.ledger_ibans;
create policy "ibans write" on public.ledger_ibans for insert to authenticated
  with check (owner_id = auth.uid() and public.can_access_ledger(ledger_id) and public.ledger_has(ledger_id, recipient_id));
drop policy if exists "ibans update" on public.ledger_ibans;
create policy "ibans update" on public.ledger_ibans for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and public.can_access_ledger(ledger_id) and public.ledger_has(ledger_id, recipient_id));
drop policy if exists "ibans delete" on public.ledger_ibans;
create policy "ibans delete" on public.ledger_ibans for delete to authenticated using (owner_id = auth.uid());

-- droits : rien pour anon, l'utile pour authenticated, tout pour la fonction push (service_role)
revoke all on public.bank_accounts, public.ledger_ibans from anon;
grant select, insert, update, delete on public.bank_accounts, public.ledger_ibans to authenticated;
grant all on public.bank_accounts, public.ledger_ibans to service_role;
revoke execute on function public.ledger_has(uuid, uuid) from public, anon;
grant execute on function public.ledger_has(uuid, uuid) to authenticated, service_role;

-- temps réel : la liste des IBAN d'un compte se met à jour quand quelqu'un active / coupe le sien
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'ledger_ibans') then
    alter publication supabase_realtime add table public.ledger_ibans;
  end if;
end $$;
