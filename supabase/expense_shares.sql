-- LePtiGrp - répartition d'une dépense par montant ou par pourcentage (Comptes)
-- expenses.split_mode : null = parts égales (comme avant), 'amount' = un montant par personne, 'percent' = un % par personne
-- expenses.shares : les valeurs saisies, dans le même ordre que expenses.split (euros ou %, 2 décimales)
-- Montants : leur somme = le montant de la dépense. % : leur somme = 100 ; part = arrondi inférieur au centime,
-- les centimes restants vont aux premières personnes de split (même règle que les parts égales).
-- Même calcul dans l'appli : parts() de src/lib/ledger.ts. Relançable. À lancer après ledger_members.sql.
-- Montant négatif = remboursement / argent reçu (ex. régularisation du gaz) : payé par = qui a reçu l'argent,
-- les parts (montants) sont alors négatives aussi ; arrondi inférieur partout (floor), comme Math.floor dans l'appli.

-- montant négatif permis (tools.sql avait amount > 0), mais jamais 0
alter table public.expenses drop constraint if exists expenses_amount_check;
alter table public.expenses drop constraint if exists expenses_amount_nonzero;
alter table public.expenses add constraint expenses_amount_nonzero check (amount <> 0);

alter table public.expenses add column if not exists split_mode text;
alter table public.expenses add column if not exists shares numeric(12, 2)[];

create or replace function public.expense_shares_ok(amount numeric, split uuid[], mode text, shares numeric[])
returns boolean language sql immutable set search_path = public as $$
  select case
    when mode is null then shares is null
    when mode not in ('amount', 'percent') or shares is null or cardinality(shares) <> cardinality(split) then false
    else (select bool_and(v is not null and (case mode when 'amount' then v * sign(amount) else v end) >= 0)
            and sum(round(v * 100)) = case mode when 'amount' then round(amount * 100) else 10000 end
          from unnest(shares) v)
  end
$$;
-- appelée par la contrainte ci-dessous avec les droits de la personne connectée : sans ce droit, tout ajout de
-- dépense échoue (« permission denied for function expense_shares_ok »)
revoke all on function public.expense_shares_ok(numeric, uuid[], text, numeric[]) from public, anon;
grant execute on function public.expense_shares_ok(numeric, uuid[], text, numeric[]) to authenticated;
alter table public.expenses drop constraint if exists expenses_shares_check;
alter table public.expenses add constraint expenses_shares_check check (public.expense_shares_ok(amount, split, split_mode, shares));

-- part d'une personne dans UNE occurrence d'une dépense, en centimes
create or replace function public.expense_part(e public.expenses, u uuid)
returns bigint language sql immutable set search_path = public as $$
  with x as (select round(e.amount * 100)::bigint c, cardinality(e.split)::bigint n),
  s as (
    select s.id, s.i, case e.split_mode
        when 'amount' then round(e.shares[s.i::int] * 100)::bigint
        when 'percent' then floor(x.c * round(e.shares[s.i::int] * 100) / 10000)::bigint
        else floor(x.c::numeric / x.n)::bigint end b
    from unnest(e.split) with ordinality s(id, i), x
  ),
  r as (select (select c from x) - sum(b) rem from s)
  select coalesce(sum(s.b + case when s.i <= r.rem then 1 else 0 end), 0)::bigint from s, r where s.id = u
$$;
revoke all on function public.expense_part(public.expenses, uuid) from public, anon;
grant execute on function public.expense_part(public.expenses, uuid) to authenticated;

-- solde (redéfini, cf. ledger_members.sql) : tient compte des parts par montant / %
create or replace function public.ledger_balance(l uuid, u uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(sum(
    ((case when e.paid_by = u then round(e.amount * 100)::bigint else 0 end) - public.expense_part(e, u))
    * public.expense_times(e)), 0)::bigint
  from expenses e
  where e.ledger_id = l and public.can_access_ledger(l)
$$;
revoke all on function public.ledger_balance(uuid, uuid) from public, anon;
grant execute on function public.ledger_balance(uuid, uuid) to authenticated;

-- activité dans le chat : changer seulement la répartition compte aussi comme une modification
drop trigger if exists on_expense_activity on public.expenses;
create trigger on_expense_activity after insert or delete or update of label, amount, paid_by, split, split_mode, shares on public.expenses
  for each row execute function public.activity_expense();
