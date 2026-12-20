-- LePtiGrp - modifier les participants de Comptes NON liés à une conversation
-- Ajout : des amis (même règle que share_tool). Retrait : seulement si le solde de la personne est à 0.
-- Le solde est recalculé ICI, côté serveur, avec la même règle que l'appli (occurrences() + balances() de LedgerPage) :
-- en centimes, payé moins sa part, une dépense récurrente comptant autant de fois qu'elle a eu lieu
-- (dates calculées à l'heure de Paris, fin de mois ramenée au dernier jour comme dans l'appli, 600 fois max).
-- Relançable. À lancer après tools.sql, tools2.sql, share.sql et iban.sql.

-- nombre de fois qu'une dépense a eu lieu jusqu'à maintenant
create or replace function public.expense_times(e public.expenses)
returns int language sql stable set search_path = public as $$
  select case when e.repeat is null then 1 else (
    select count(*)::int from generate_series(0, 599) k
    where ((e.spent_at at time zone 'Europe/Paris')
            + case e.repeat when 'week' then make_interval(days => 7 * k)
                            when 'month' then make_interval(months => k)
                            else make_interval(years => k) end) at time zone 'Europe/Paris'
          <= least(now(), coalesce(e.repeat_until, 'infinity'::timestamptz))
  ) end
$$;

-- solde d'une personne dans des Comptes, en centimes (> 0 : on lui doit, < 0 : elle doit)
-- ATTENTION : redéfini par expense_shares.sql (parts par montant / %) : relancer expense_shares.sql après ce fichier.
create or replace function public.ledger_balance(l uuid, u uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(sum(
    (case when e.paid_by = u then c else 0 end
     - coalesce((select sum(c / n + case when i <= c % n then 1 else 0 end)
                 from unnest(e.split) with ordinality s(id, i) where s.id = u), 0)
    ) * public.expense_times(e)), 0)::bigint
  from expenses e
  cross join lateral (select round(e.amount * 100)::bigint c, cardinality(e.split)::bigint n) x
  where e.ledger_id = l and public.can_access_ledger(l)
$$;
revoke all on function public.ledger_balance(uuid, uuid) from public, anon;
grant execute on function public.ledger_balance(uuid, uuid) to authenticated;
revoke all on function public.expense_times(public.expenses) from public, anon;
grant execute on function public.expense_times(public.expenses) to authenticated;

-- ajoute (amis) et retire (solde à 0) des participants ; renvoie la nouvelle liste
create or replace function public.edit_ledger_participants(ledger uuid, add uuid[], remove uuid[])
returns uuid[] language plpgsql security definer set search_path = public as $$
declare
  conv uuid; parts uuid[]; gone uuid[]; who uuid; b bigint;
begin
  select conversation_id, participants into conv, parts from ledgers where id = ledger for update;
  if parts is null or not (auth.uid() = any(parts)) then raise exception 'Introuvable ou pas d''accès'; end if;
  if conv is not null then raise exception 'Lié à une conversation : ce sont ses membres qui y ont accès'; end if;

  -- ajouts : mêmes contrôles et même notif que le partage (amis seulement, 100 max)
  if cardinality(coalesce(add, '{}')) > 0 then
    parts := public.share_tool('accounts', ledger, add);
  end if;

  -- retraits : seulement des participants dont le solde est à 0
  select coalesce(array_agg(distinct p), '{}') into gone from unnest(coalesce(remove, '{}')) p where p = any(parts);
  if cardinality(gone) = 0 then return parts; end if;
  foreach who in array gone loop
    b := public.ledger_balance(ledger, who);
    if b <> 0 then
      raise exception '% a encore un solde de % € : il faut être quitte pour être retiré',
        coalesce((select display_name from profiles where id = who), 'Cette personne'),
        replace(to_char(b / 100.0, 'FM999999990.00'), '.', ',');
    end if;
  end loop;
  parts := array(select p from unnest(parts) p where not p = any(gone));
  if cardinality(parts) = 0 then raise exception 'Il faut garder au moins une personne'; end if;
  update ledgers set participants = parts where id = ledger;
  -- IBAN partagés : les copies reçues et envoyées par les partants disparaissent
  if to_regclass('public.ledger_ibans') is not null then
    delete from ledger_ibans where ledger_id = ledger and (owner_id = any(gone) or recipient_id = any(gone));
  end if;
  return parts;
end $$;
revoke all on function public.edit_ledger_participants(uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.edit_ledger_participants(uuid, uuid[], uuid[]) to authenticated;
