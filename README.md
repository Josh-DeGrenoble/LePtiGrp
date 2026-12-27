# LePtiGrp

Appli de groupe entre amis, installable depuis un simple lien (PWA, iPhone et Android) :
chat chiffré de bout en bout (texte, photos, vidéos, fichiers, réactions, réponses, envoi programmé),
et outils partagés : pense-bêtes, comptes (qui doit à qui, IBAN chiffré), sondages, calendrier, Père Noël secret.

**Stack** : React + TypeScript + Vite (PWA, service worker) · Supabase (Postgres, auth, temps réel, stockage, fonction `push`) · libsodium.

## Installer ou mettre à jour la base

Un seul fichier : [`supabase/install.sql`](supabase/install.sql), **relançable sans risque**, qui contient tous les
fichiers SQL dans le bon ordre (généré par `node scripts/build-install.mjs`, ne pas le modifier à la main).

1. Database > *Extensions* : activer `pg_cron` et `pg_net` (le fichier essaie aussi de les activer).
2. SQL Editor : créer le secret du Vault une fois : `select vault.create_secret('<secret>', 'push_secret');`
3. SQL Editor > coller `install.sql` en entier > *Run*.
4. SQL Editor : lancer [`supabase/check.sql`](supabase/check.sql) : toutes les lignes doivent être ✅ OK.
5. S'ajouter comme admin : `insert into public.app_admins select id from auth.users where email = '<ton email>';`

Après une PR qui touche au SQL : relancer `install.sql` puis `check.sql`. Plus de liste de fichiers à lancer dans l'ordre.

**Nouveau fichier SQL** : l'ajouter dans `ORDER` de `scripts/build-install.mjs` et dans `check.sql`, puis
`node scripts/build-install.mjs`. La CI refuse une PR dont `install.sql` n'est pas à jour.

Scripts ponctuels (jamais dans `install.sql`) : [`supabase/outils/`](supabase/outils/)
- `remove-test-accounts.sql` : supprime les comptes de test de `seed.sql` (signalés par `check.sql`)
- `space.sql` : ce qui prend de la place · `diag-notifs.sql` : notif reçue sans message
- `reset.sql`, `purge-accounts.sql` : remise à zéro (**irréversible**) · `seed.sql` : ancien jeu de test

## Fonction push (notifications)

Edge Functions > `push` > coller [`supabase/functions/push/index.ts`](supabase/functions/push/index.ts) > *Deploy*,
*Verify JWT* désactivé. Secrets : `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `PUSH_SECRET` (= `push_secret` du Vault).
Mails du Père Noël secret (facultatif) : `BREVO_API_KEY` (compte gratuit [Brevo](https://www.brevo.com), 300 mails/jour) et
`MAIL_FROM` (adresse d'expéditeur validée dans Brevo > *Senders*). Sans eux, l'appli affiche « pas encore configuré ».
La CI vérifie que le fichier compile (une erreur = plus aucune notif serveur).

## Auth

Authentication > Providers : Email (et Google si voulu). URL Configuration : *Site URL* = l'adresse de l'appli,
et `/reset` dans les *Redirect URLs* (mot de passe oublié).

## Sauvegardes

Le plan gratuit Supabase n'en fait aucune. Le workflow [`backup.yml`](.github/workflows/backup.yml) fait chaque nuit
un dump complet (rôles, structure, données, comptes), chiffré avec gpg, gardé 30 jours dans GitHub > *Actions* > *Sauvegarde* > *Artifacts*.
Il garde aussi le projet éveillé (pause après 7 jours sans activité).

À faire une fois (GitHub > Settings > Secrets and variables > Actions > *New repository secret*) :
- `SUPABASE_DB_URL` : Supabase > *Connect* > **Session pooler** > URI (remplacer `[YOUR-PASSWORD]` par le mot de passe de la base)
- `BACKUP_PASSPHRASE` : une longue phrase, **notée ailleurs** (sans elle, la sauvegarde est illisible)

Puis Actions > *Sauvegarde* > *Run workflow* pour tester.

Restaurer (dans une base vide, avec le client Postgres) :

```bash
gpg -d leptigrp-AAAA-MM-JJ.tar.gz.gpg | tar xz
psql "$DB" -f dump/roles.sql && psql "$DB" -f dump/schema.sql && psql "$DB" -f dump/data.sql
```

Non sauvegardés : les fichiers des buckets (photos, vidéos : chiffrés, la clé est dans les messages) et les secrets du Vault.

## Développement

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # tests unitaires (Vitest)
npm run build    # types + version de prod dans dist/
npm run lint
```

La CI ([`ci.yml`](.github/workflows/ci.yml)) lance à chaque PR : types, lint, tests, build, compilation de la fonction push,
et `install.sql` deux fois sur une base Supabase vide puis `check.sql`.

Mise en ligne : Vercel déploie chaque push sur `main` et crée une préversion par PR (à ouvrir sur le téléphone
avant de merger une PR qui touche au chat, au chiffrement ou au service worker).

## Chiffrement de bout en bout

- Clés du compte (X25519 + Ed25519) dérivées du mot de passe par Argon2id sur le téléphone : une moitié sert de mot de passe
  Supabase, l'autre ouvre la sauvegarde des clés (`key_backups`). Le vrai mot de passe ne quitte jamais le téléphone.
- Une clé par conversation et par « epoch » (renouvelée à chaque arrivée ou départ), scellée pour chaque membre ;
  messages chiffrés (XChaCha20-Poly1305) et signés. Photos, vidéos, fichiers : une clé par fichier, dans le message chiffré.
- Mot de passe oublié = historique perdu (sauf si la clé est encore sur le téléphone).
- Les outils (pense-bêtes, comptes, sondages, calendrier) ne sont pas chiffrés, sauf l'IBAN et les pièces jointes des événements.

## Installer l'appli sur un téléphone

- **Android** : ouvrir le lien dans Chrome > menu ⋮ > *Installer l'application*.
- **iPhone** : ouvrir le lien dans Safari > Partager > *Sur l'écran d'accueil*.
