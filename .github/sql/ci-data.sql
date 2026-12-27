-- CI : données « comme en prod » entre les deux passages d'install.sql, pour vérifier qu'un
-- relancement accepte les lignes déjà là (12/12 : message supprimé refusé par e2ee.sql).
-- Triggers coupés (replica) : on écrit directement l'état final des lignes.
insert into auth.users (id, email, aud, role) values ('00000000-0000-0000-0000-0000000c1001', 'ci@test.invalid', 'authenticated', 'authenticated') on conflict do nothing;
-- le profil est créé par le trigger handle_new_user
set session_replication_role = replica;
insert into public.conversations (id, is_group, name) values ('00000000-0000-0000-0000-0000000c2001', true, 'CI') on conflict do nothing;
insert into public.members (conversation_id, user_id) values ('00000000-0000-0000-0000-0000000c2001', '00000000-0000-0000-0000-0000000c1001') on conflict do nothing;
-- message supprimé (ni texte ni chiffré)
insert into public.messages (conversation_id, author_id, kind, deleted_at)
  values ('00000000-0000-0000-0000-0000000c2001', '00000000-0000-0000-0000-0000000c1001', 'msg', now());
-- message chiffré
insert into public.messages (conversation_id, author_id, kind, epoch, ciphertext, client_id)
  values ('00000000-0000-0000-0000-0000000c2001', '00000000-0000-0000-0000-0000000c1001', 'msg', 1, 'x', gen_random_uuid());
set session_replication_role = origin;
-- anniversaire (29 février sans année)
insert into public.birthdays (user_id, day, month) select '00000000-0000-0000-0000-0000000c1001', 29, 2 on conflict do nothing;
