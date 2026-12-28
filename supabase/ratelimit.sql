-- =====================================================================
-- LePtiGrp - limite de débit : un compte ne peut pas remplir la base en boucle (script, bug, appui bloqué).
-- Relançable sans risque. Compteur par personne, par table et par fenêtre (minute / heure / jour).
-- Les écritures faites par d'autres triggers (activité, journal…) et par le serveur (cron, fonction push) ne comptent pas.
-- Limites larges : un usage normal ne les touche jamais. À ajuster dans la liste en bas.
-- =====================================================================
create table if not exists public.rate_hits (
  user_id uuid not null,
  what    text not null,
  win     timestamptz not null,
  n       int not null default 1,
  primary key (user_id, what, win)
);
alter table public.rate_hits enable row level security;  -- aucune policy : personne ne lit ni n'écrit directement
revoke all on public.rate_hits from anon, authenticated;

-- Arguments du trigger : max, fenêtre ('minute' | 'hour' | 'day')
create or replace function public.rate_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  lim int := TG_ARGV[0]::int;
  per text := TG_ARGV[1];
  c int;
begin
  if uid is null or pg_trigger_depth() > 1 then return new; end if;
  insert into rate_hits (user_id, what, win) values (uid, TG_TABLE_NAME || ':' || per, date_trunc(per, now()))
  on conflict (user_id, what, win) do update set n = rate_hits.n + 1
  returning n into c;
  if c > lim then
    raise exception 'Trop d''actions d''un coup : attends un peu avant de recommencer.' using errcode = 'P0429';
  end if;
  return new;
end $$;
revoke all on function public.rate_limit() from public, anon, authenticated;

-- Pose (ou repose) les triggers ; une table absente (fichier pas lancé) est ignorée
do $$
declare r record;
begin
  for r in select * from (values
    ('messages', 40, 'minute'), ('messages', 3000, 'day'),
    ('message_reactions', 60, 'minute'),
    ('scheduled_messages', 30, 'hour'),
    ('conversations', 20, 'hour'),
    ('lists', 30, 'hour'), ('list_items', 300, 'hour'),
    ('ledgers', 30, 'hour'), ('expenses', 200, 'hour'),
    ('events', 30, 'hour'), ('polls', 30, 'hour'), ('poll_answers', 200, 'hour'),
    ('santas', 20, 'hour'), ('santa_guests', 60, 'day'),
    ('reminders', 100, 'hour'), ('tags', 100, 'hour'), ('conv_epochs', 200, 'hour'),
    ('feedback', 10, 'hour')
  ) as t(tbl, lim, per) loop
    if to_regclass('public.' || r.tbl) is null then continue; end if;
    execute format('drop trigger if exists %I on public.%I', 'rate_' || r.per, r.tbl);
    execute format('create trigger %I before insert on public.%I for each row execute function public.rate_limit(%L, %L)',
                   'rate_' || r.per, r.tbl, r.lim, r.per);
  end loop;
end $$;

-- Ménage : compteurs de plus de 2 jours
do $$ begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'rate-cleanup';
    perform cron.schedule('rate-cleanup', '41 4 * * *', $c$delete from public.rate_hits where win < now() - interval '2 days'$c$);
  end if;
end $$;
