// Génère supabase/install.sql : tous les fichiers SQL de l'appli, dans le bon ordre, en un seul fichier relançable.
// Usage : node scripts/build-install.mjs   (la CI vérifie que install.sql est à jour)
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = new URL('../supabase/', import.meta.url).pathname
// Ordre = celui de check.sql. Un nouveau fichier SQL : l'ajouter ici ET dans check.sql.
export const ORDER = [
  'schema.sql', 'permissions.sql', 'random-avatar.sql', 'avatars.sql', 'push.sql', 'e2ee.sql', 'extras.sql',
  'account.sql', 'tools.sql', 'tools2.sql', 'media.sql', 'event.sql', 'cleanup.sql', 'activity.sql',
  'calendar.sql', 'event_files.sql', 'reactions.sql', 'activity-merge.sql', 'tool_rights.sql', 'beers.sql',
  'stats.sql', 'usage.sql', 'santa.sql', 'deleted.sql', 'share.sql', 'friends.sql', 'circles.sql',
  'orphans.sql', 'members.sql', 'rights-defaults.sql', 'grants.sql', 'security.sql', 'push-log.sql',
  'security2.sql', 'snap.sql', 'scheduled.sql', 'poll_types.sql', 'iban.sql', 'deleted-preview.sql',
  'ledger_members.sql', 'conv-defaults.sql', 'media-ttl.sql', 'crashes.sql', 'ratelimit.sql', 'tool-created.sql',
  'new-users.sql', 'event-notes.sql', 'expense_shares.sql', 'list_photos.sql', 'housekeeping.sql', 'cancel.sql', 'tool-quiet.sql',
  'poll_vote_modes.sql', 'list_members.sql', 'widget.sql', 'birthdays.sql', 'event-reminders.sql', 'notifs.sql', 'event-birthday.sql', 'announcements.sql', 'tool-dm.sql',
  // Toujours à la fin : referment ce que les fichiers précédents ont pu rouvrir
  'security.sql', 'security2.sql', 'deleted-preview.sql',
]

const out = [
  '-- =====================================================================',
  '-- LePtiGrp - INSTALLATION COMPLÈTE (fichier généré, ne pas modifier à la main)',
  '-- Généré par scripts/build-install.mjs à partir des fichiers de supabase/.',
  '-- Relançable sans risque : à coller en entier dans Supabase > SQL Editor > Run.',
  '-- Prérequis : extensions pg_cron et pg_net activées (Database > Extensions),',
  "-- secret push_secret dans le Vault (voir README). Ensuite : lancer check.sql.",
  '-- =====================================================================',
  '',
  'create extension if not exists pg_cron;',
  'create extension if not exists pg_net with schema extensions;',
  '',
  '-- Tout ou rien : une erreur annule tout le fichier (pas de base à moitié modifiée).',
  'begin;',
]
for (const f of ORDER) {
  let sql = readFileSync(join(dir, f), 'utf8').trimEnd()
  // schema.sql (V1) n'est pas relançable et ses fonctions ont été remplacées depuis par les fichiers suivants :
  // on ne le lance que sur une base vide.
  if (f === 'schema.sql') sql = `do $install$ begin\n  if to_regclass('public.profiles') is null then\n    execute $schema$\n${sql}\n$schema$;\n  end if;\nend $install$;`
  out.push('', `-- #####################################################################`, `-- ${f}`, `-- #####################################################################`, sql, '')
}
out.push('commit;')
const text = out.join('\n') + '\n'
if (process.argv.includes('--check')) {
  const cur = (() => { try { return readFileSync(join(dir, 'install.sql'), 'utf8') } catch { return '' } })()
  if (cur !== text) { console.error('supabase/install.sql n\'est pas à jour : lancer node scripts/build-install.mjs'); process.exit(1) }
  console.log('install.sql à jour')
} else {
  writeFileSync(join(dir, 'install.sql'), text)
  console.log(`install.sql : ${ORDER.length} fichiers, ${Math.round(text.length / 1024)} Ko`)
}
