-- =====================================================================
-- LePtiGrp - plantages remontés automatiquement par l'appli (écran « Oups », erreurs JavaScript)
-- Vus par les admins dans /admin > Plantages. Relançable sans risque.
-- Aucun contenu de message : seulement le texte de l'erreur, la page, la version et le téléphone.
-- Max 30 remontées par personne et par heure ; effacées après 30 jours (pg_cron).
-- =====================================================================
create table if not exists public.crash_reports (
  id         bigint generated always as identity primary key,
  user_id    uuid default auth.uid() references public.profiles on delete set null,
  message    text not null check (char_length(message) between 1 and 500),
  stack      text check (char_length(stack) <= 4000),
  page       text check (char_length(page) <= 200),
  version    text check (char_length(version) <= 200),
  device     text check (char_length(device) <= 300),
  source     text not null default 'js' check (source in ('boundary', 'js', 'promise', 'offline')),
  created_at timestamptz not null default now()
);
-- 'media' : vidéo que le téléphone n'arrive pas à lire / compresser (diagnostic, 12/12)
alter table public.crash_reports drop constraint if exists crash_reports_source_check;
alter table public.crash_reports add constraint crash_reports_source_check check (source in ('boundary', 'js', 'promise', 'offline', 'media'));
create index if not exists crash_reports_created on public.crash_reports (created_at desc);
alter table public.crash_reports enable row level security;
drop policy if exists "crash send" on public.crash_reports;
create policy "crash send" on public.crash_reports for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "crash admin read" on public.crash_reports;
create policy "crash admin read" on public.crash_reports for select to authenticated using (public.is_app_admin());
drop policy if exists "crash admin delete" on public.crash_reports;
create policy "crash admin delete" on public.crash_reports for delete to authenticated using (public.is_app_admin());
revoke all on public.crash_reports from anon;
grant select, insert, delete on public.crash_reports to authenticated;

-- Pas plus de 30 par heure et par personne (une boucle d'erreurs ne remplit pas la base) ; heure du serveur
create or replace function public.crash_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_at := now();
  if (select count(*) from crash_reports where user_id = new.user_id and created_at > now() - interval '1 hour') >= 30 then
    return null;  -- ignoré sans erreur
  end if;
  return new;
end $$;
revoke all on function public.crash_guard() from public, anon, authenticated;
drop trigger if exists crash_guard on public.crash_reports;
create trigger crash_guard before insert on public.crash_reports for each row execute function public.crash_guard();

-- Ménage quotidien
do $$ begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'crash-cleanup';
    perform cron.schedule('crash-cleanup', '23 4 * * *', $c$delete from public.crash_reports where created_at < now() - interval '30 days'$c$);
  end if;
end $$;
