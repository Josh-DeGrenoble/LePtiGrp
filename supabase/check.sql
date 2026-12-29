-- =====================================================================
-- LePtiGrp - contrôle : quels fichiers SQL sont appliqués en base ?
-- LECTURE SEULE : ne crée ni ne modifie rien. À coller dans le SQL Editor de Supabase.
--
-- Une ligne par fichier, dans l'ordre conseillé de lancement :
--   ✅ OK        tous les éléments clés sont là
--   ⚠️ PARTIEL   le fichier a été lancé mais une partie manque (ou un fichier plus ancien l'a écrasée)
--   ❌ MANQUANT  aucun élément trouvé
-- La colonne « manque » liste ce qui n'est pas en base.
-- Non contrôlés (scripts ponctuels, dans supabase/outils/) : seed.sql, reset.sql, purge-accounts.sql, diag-notifs.sql, space.sql.
-- Dernière ligne : contrôles généraux (tables sans RLS, comptes de test restés en base).
-- À mettre à jour quand un nouveau fichier SQL est ajouté.
-- =====================================================================
with c(ordre, fichier, type, a, b) as (values
  -- type : table | col (table, colonne) | fn | src (fonction, texte attendu dans son code) | trg
  --        con (contrainte, texte attendu) | bucket | cron | pub (realtime) | noexec / noupd (droit refermé)
  --        upd (colonne modifiable) | def (table, colonne|texte attendu dans le défaut) | svc (service_role lit la table) | pol (table, nom|texte attendu) | nofk
  ( 1, 'schema.sql',        'table',  'profiles', null), ( 1, 'schema.sql', 'table', 'conversations', null),
  ( 1, 'schema.sql',        'table',  'members', null),  ( 1, 'schema.sql', 'table', 'messages', null),
  ( 1, 'schema.sql',        'table',  'friendships', null), ( 1, 'schema.sql', 'table', 'tags', null),
  ( 1, 'schema.sql',        'table',  'friend_tags', null), ( 1, 'schema.sql', 'fn', 'create_group', null),
  ( 1, 'schema.sql',        'fn',     'get_or_create_dm', null), ( 1, 'schema.sql', 'trg', 'on_auth_user_created', null),
  ( 1, 'schema.sql',        'pub',    'messages', null),

  ( 2, 'permissions.sql',   'col',    'conversations', 'permissions'), ( 2, 'permissions.sql', 'fn', 'can', null),
  ( 2, 'permissions.sql',   'fn',     'default_permission', null), ( 2, 'permissions.sql', 'fn', 'update_group_settings', null),
  ( 2, 'permissions.sql',   'fn',     'update_group_info', null),

  ( 3, 'random-avatar.sql', 'fn',     'random_avatar', null), ( 3, 'random-avatar.sql', 'src', 'handle_new_user', 'random_avatar'),
  ( 4, 'avatars.sql',       'bucket', 'avatars', null),

  ( 5, 'e2ee.sql',          'table',  'user_keys', null), ( 5, 'e2ee.sql', 'table', 'conv_epochs', null),
  ( 5, 'e2ee.sql',          'table',  'key_backups', null), ( 5, 'e2ee.sql', 'col', 'messages', 'ciphertext'),
  ( 5, 'e2ee.sql',          'col',    'messages', 'epoch'), ( 5, 'e2ee.sql', 'trg', 'messages_require_e2ee', null),

  ( 6, 'push.sql',          'table',  'push_subscriptions', null), ( 6, 'push.sql', 'col', 'messages', 'client_id'),
  ( 6, 'push.sql',          'fn',     'notify_push', null), ( 6, 'push.sql', 'fn', 'save_push_subscription', null),
  ( 6, 'push.sql',          'trg',    'on_message_push', null),

  ( 7, 'extras.sql',        'table',  'feedback', null), ( 7, 'extras.sql', 'table', 'app_admins', null),
  ( 7, 'extras.sql',        'fn',     'is_app_admin', null), ( 7, 'extras.sql', 'fn', 'conv_sizes', null),
  ( 7, 'extras.sql',        'trg',    'on_group_avatar', null),

  ( 8, 'account.sql',       'col',    'profiles', 'deleted_at'), ( 8, 'account.sql', 'fn', 'delete_my_account', null),
  ( 8, 'account.sql',       'trg',    'on_friendship_deleted_check', null), ( 8, 'account.sql', 'nofk', 'profiles_id_fkey', null),
  ( 8, 'account.sql',       'src',    'delete_my_account', 'leptigrp.account'),

  ( 9, 'tools.sql',         'table',  'lists', null), ( 9, 'tools.sql', 'table', 'list_items', null),
  ( 9, 'tools.sql',         'table',  'list_claims', null), ( 9, 'tools.sql', 'table', 'ledgers', null),
  ( 9, 'tools.sql',         'table',  'expenses', null), ( 9, 'tools.sql', 'table', 'polls', null),
  ( 9, 'tools.sql',         'table',  'poll_votes', null), ( 9, 'tools.sql', 'table', 'reminders', null),
  ( 9, 'tools.sql',         'col',    'lists', 'participants'), ( 9, 'tools.sql', 'col', 'messages', 'poll_id'),
  ( 9, 'tools.sql',         'col',    'reminders', 'client_id'), ( 9, 'tools.sql', 'fn', 'tool_access', null),
  ( 9, 'tools.sql',         'fn',     'send_due_reminders', null), ( 9, 'tools.sql', 'cron', 'send-reminders', null),

  (10, 'tools2.sql',        'col',    'expenses', 'repeat'), (10, 'tools2.sql', 'col', 'polls', 'closes_at'),
  (10, 'tools2.sql',        'col',    'polls', 'dates'), (10, 'tools2.sql', 'fn', 'edit_poll', null),
  (10, 'tools2.sql',        'fn',     'close_poll', null), (10, 'tools2.sql', 'trg', 'on_vote_closed', null),

  (11, 'media.sql',         'col',    'messages', 'has_media'), (11, 'media.sql', 'fn', 'media_conv', null),
  (11, 'media.sql',         'trg',    'conv_epochs_guard', null), (11, 'media.sql', 'bucket', 'media', null),


  (13, 'cleanup.sql',       'fn',     'purge_media', null), (13, 'cleanup.sql', 'fn', 'purge_hidden_dm', null),
  (13, 'cleanup.sql',       'src',    'delete_group', 'purge_media'), (13, 'cleanup.sql', 'trg', 'on_dm_hidden', null),
  (13, 'cleanup.sql',       'trg',    'on_member_gone', null),

  (14, 'activity.sql',      'col',    'messages', 'kind'), (14, 'activity.sql', 'col', 'messages', 'tool'),
  (14, 'activity.sql',      'col',    'members', 'show_tools'), (14, 'activity.sql', 'col', 'members', 'notify_tools'),
  (14, 'activity.sql',      'col',    'profiles', 'show_tools_default'), (14, 'activity.sql', 'col', 'lists', 'ledger_id'),
  (14, 'activity.sql',      'fn',     'log_activity', null), (14, 'activity.sql', 'src', 'my_conversations', 'show_tools'),
  (14, 'activity.sql',      'trg',    'on_expense_activity', null), (14, 'activity.sql', 'trg', 'on_list_item_activity', null),
  (14, 'activity.sql',      'trg',    'on_vote_activity', null), (14, 'activity.sql', 'trg', 'on_list_ledger', null),
  (14, 'activity.sql',      'con',    'messages_kind_check', '''member'''),

  (15, 'calendar.sql',      'table',  'events', null), (15, 'calendar.sql', 'table', 'event_replies', null),
  (15, 'calendar.sql',      'col',    'events', 'repeat'), (15, 'calendar.sql', 'col', 'events', 'end_day'),
  (15, 'calendar.sql',      'upd',    'events', 'end_day'), (15, 'calendar.sql', 'src', 'activity_event', 'end_day'),
  (15, 'calendar.sql',      'fn',     'can_access_event', null),
  (15, 'calendar.sql',      'trg',    'on_event_activity', null),

  (15, 'event_files.sql',   'table',  'event_files', null), (15, 'event_files.sql', 'bucket', 'event-files', null),
  (15, 'event_files.sql',   'fn',     'event_file_ok', null), (15, 'event_files.sql', 'trg', 'on_event_file_deleted', null),
  (15, 'event_files.sql',   'trg',    'event_files_limit', null), (15, 'event_files.sql', 'upd', 'event_files', 'shared'),

  (16, 'reactions.sql',     'table',  'message_reactions', null), (16, 'reactions.sql', 'pub', 'message_reactions', null),

  (17, 'tool_rights.sql',   'fn',     'tool_right', null), (17, 'tool_rights.sql', 'fn', 'guard_tool', null),
  (17, 'tool_rights.sql',   'trg',    'guard_tool', null), (17, 'tool_rights.sql', 'src', 'guard_tool', 'leptigrp.account'),

  (17, 'activity-merge.sql', 'col',  'messages', 'activity_keys'), (17, 'activity-merge.sql', 'fn', 'log_activity_kv', null),
  (17, 'activity-merge.sql', 'src',  'activity_list_item', 'log_activity_kv'), (17, 'activity-merge.sql', 'src', 'activity_claim', 'log_activity_kv'),
  (17, 'activity-merge.sql', 'src',  'activity_event_reply', 'log_activity_kv'),

  (18, 'beers.sql',         'table',  'beers', null), (18, 'beers.sql', 'fn', 'owe_beer', null),
  (18, 'beers.sql',         'fn',     'beer_board', null),

  (19, 'stats.sql',         'fn',     'app_stats', null), (19, 'stats.sql', 'fn', 'stat_count', null),

  (20, 'usage.sql',         'table',  'usage_alerts', null), (20, 'usage.sql', 'fn', 'app_usage', null),
  (20, 'usage.sql',         'fn',     'check_usage', null), (20, 'usage.sql', 'cron', 'check-usage', null),
  (20, 'usage.sql',         'fn',     'usage_status', null), (20, 'usage.sql', 'trg', 'usage_guard', null), (20, 'usage.sql', 'col', 'usage_alerts', 'pct'),
  (20, 'usage.sql',         'src',    'usage_guard_message', 'new.kind'),

  (21, 'santa.sql',         'table',  'santas', null), (21, 'santa.sql', 'table', 'santa_players', null),
  (21, 'santa.sql',         'table',  'santa_pairs', null), (21, 'santa.sql', 'fn', 'draw_santa', null),
  (21, 'santa.sql',         'fn',     'reset_santa', null), (21, 'santa.sql', 'trg', 'santa_guard', null),
  (21, 'santa.sql',         'trg',    'on_santa_draw', null), (21, 'santa.sql', 'trg', 'on_santa_seed', null),
  (21, 'santa.sql',         'table',  'santa_guests', null), (21, 'santa.sql', 'table', 'santa_guest_mails', null),
  (21, 'santa.sql',         'table',  'santa_exclusions', null), (21, 'santa.sql', 'col', 'santa_pairs', 'receiver_guest'),
  (21, 'santa.sql',         'src',    'draw_santa', 'santa_exclusions'), (21, 'santa.sql', 'fn', 'resend_santa_mail', null),
  (21, 'santa.sql',         'noexec', 'public.queue_santa_mails(uuid,uuid)', null), (21, 'santa.sql', 'pub', 'santa_guest_mails', null),
  (21, 'santa.sql',         'trg',    'on_santa_activity', null), (21, 'santa.sql', 'con', 'messages_tool_check', '''santa'''),

  (22, 'deleted.sql',       'col',    'messages', 'deleted_at'), (22, 'deleted.sql', 'col', 'messages', 'deleted_by'),
  (22, 'deleted.sql',       'con',    'messages_content_check', 'deleted_at'),
  (22, 'deleted.sql',       'src',    'delete_message', 'deleted_at = now()'),

  (23, 'share.sql',         'fn',     'share_tool', null), (23, 'share.sql', 'fn', 'set_tool_conv', null),

  (24, 'friends.sql',       'fn',     'is_admin_user', null), (24, 'friends.sql', 'fn', 'app_admin_ids', null),
  (24, 'friends.sql',       'fn',     'befriend_admins', null), (24, 'friends.sql', 'fn', 'friend_suggestions', null),
  (24, 'friends.sql',       'fn',     'add_suggested_friend', null), (24, 'friends.sql', 'trg', 'on_app_admin_befriend', null),
  (24, 'friends.sql',       'trg',    'on_profile_befriend_admins', null), (24, 'friends.sql', 'src', 'remove_friend', 'app_admins'),

  (25, 'circles.sql',       'table',  'friend_circles', null), (25, 'circles.sql', 'table', 'circle_members', null),
  (25, 'circles.sql',       'fn',     'join_circle', null), (25, 'circles.sql', 'fn', 'circle_can', null),
  (25, 'circles.sql',       'fn',     'rename_circle', null), (25, 'circles.sql', 'fn', 'circle_people', null),
  (25, 'circles.sql',       'src',    'circle_add', 'is_friend'),
  (25, 'circles.sql',       'fn',     'set_circle_color', null), (25, 'circles.sql', 'src', 'list_circles', 'c.color'),

  (26, 'orphans.sql',       'fn',     'admin_orphan_accounts', null), (26, 'orphans.sql', 'fn', 'admin_delete_orphans', null),
  (26, 'orphans.sql',       'src',    'orphan_protected', 'app_admins'), (26, 'orphans.sql', 'fn', 'orphan_candidates', null),
  (26, 'orphans.sql',       'fn',     'delete_orphans', null),

  (27, 'members.sql',       'col',    'conversations', 'share_history'), (27, 'members.sql', 'table', 'conv_key_shares', null),
  (27, 'members.sql',       'fn',     'set_share_history', null), (27, 'members.sql', 'fn', 'log_member', null),
  (27, 'members.sql',       'trg',    'on_member_log', null), (27, 'members.sql', 'con', 'conv_key_shares_pkey', 'created_by'),
  (27, 'members.sql',       'src',    'messages_require_e2ee', '''member'''),

  (28, 'rights-defaults.sql', 'src',  'default_permission', 'when ''pin'' then ''all'''),
  (28, 'rights-defaults.sql', 'src',  'default_permission', 'when ''kick'' then ''admins'''),

  (29, 'grants.sql',        'upd',    'members', 'last_read_at'), (29, 'grants.sql', 'svc', 'messages', null),
  (29, 'grants.sql',        'svc',    'events', null), (29, 'grants.sql', 'svc', 'santas', null),

  (30, 'security.sql',      'table',  'friend_code_attempts', null), (30, 'security.sql', 'fn', 'check_vote', null),
  (30, 'security.sql',      'trg',    'on_vote_check', null), (30, 'security.sql', 'trg', 'on_member_hidden_at', null),
  (30, 'security.sql',      'src',    'add_friend_by_code', 'friend_code_attempts'),
  (30, 'security.sql',      'src',    'add_friend_by_code', 'pg_advisory_xact_lock'), (30, 'security.sql', 'src', 'get_or_create_dm', 'pg_advisory_xact_lock'),
  (30, 'security.sql',      'src',    'check_vote', 'votes_per_person'),
  (30, 'security.sql',      'src',    'set_member_role', 'me_role is null'),
  (30, 'security.sql',      'pol',    'messages', 'messages insert|polls'),
  (30, 'security.sql',      'noupd',  'lists', null), (30, 'security.sql', 'noupd', 'events', null),
  (30, 'security.sql',      'noupd',  'santas', null),
  (30, 'security.sql',      'noupd',  'event_files', null), (29, 'grants.sql', 'svc', 'event_files', null),
  (30, 'security.sql',      'noexec', 'public.send_due_reminders()', null),
  (30, 'security.sql',      'noexec', 'public.purge_media(uuid)', null),
  (30, 'security.sql',      'noexec', 'public.stat_count(text, text)', null),
  (30, 'security.sql',      'noexec', 'public.circle_enroll(uuid, uuid)', null),
  (30, 'security.sql',      'noexec', 'public.log_activity_kv(uuid, text, uuid, text, text, text, text, text)', null),

  (31, 'push-log.sql',      'table',  'push_log', null), (31, 'push-log.sql', 'svc', 'push_log', null),
  (31, 'push-log.sql',      'src',    'notify_push', 'timeout_milliseconds'),
  (31, 'push-log.sql',      'pol',    'push_log', 'push log admin read|'),

  (32, 'security2.sql',     'trg',    'messages_client_guard', null), (32, 'security2.sql', 'src', 'delete_message', 'coalesce(m.author_id'),
  (32, 'security2.sql',     'src',    'leave_conversation', 'user_id = auth.uid()) then return'),
  (32, 'security2.sql',     'src',    'set_member_role', 'ne fais pas partie'),
  (32, 'security2.sql',     'fn',     'valid_avatar', null), (32, 'security2.sql', 'trg', 'profile_guard', null),
  (32, 'security2.sql',     'trg',    'zz_conv_avatar_guard', null), (32, 'security2.sql', 'con', 'push_endpoint_check', 'googleapis'),
  (32, 'security2.sql',     'mime',   'media', 'application/octet-stream'), (32, 'security2.sql', 'noanon', 'public', null),

  (33, 'snap.sql',          'col',    'messages', 'media_kind'), (33, 'snap.sql', 'col', 'messages', 'snap'), (33, 'snap.sql', 'src', 'unseen_media', 'm.snap'), (33, 'snap.sql', 'table', 'media_views', null),
  (33, 'snap.sql',          'fn',     'mark_media_seen', null), (33, 'snap.sql', 'fn', 'unseen_media', null),

  (34, 'scheduled.sql',     'table',  'scheduled_messages', null), (34, 'scheduled.sql', 'fn', 'send_scheduled_messages', null),
  (34, 'scheduled.sql',     'cron',   'send-scheduled', null), (34, 'scheduled.sql', 'noexec', 'public.send_scheduled_messages()', null),

  (35, 'poll_types.sql',    'col',    'polls', 'kind'), (35, 'poll_types.sql', 'table', 'poll_answers', null),
  (35, 'poll_types.sql',    'con',    'polls_options_check', 'kind'), (35, 'poll_types.sql', 'trg', 'on_answer_check', null),
  (35, 'poll_types.sql',    'trg',    'on_answer_activity', null), (35, 'poll_types.sql', 'pub', 'poll_answers', null),
  (35, 'poll_types.sql',    'col',    'poll_answers', 'n'), (35, 'poll_types.sql', 'col', 'polls', 'vote_after'),
  (35, 'poll_types.sql',    'table',  'poll_answer_votes', null), (35, 'poll_types.sql', 'fn', 'close_poll_vote', null),
  (35, 'poll_types.sql',    'trg',    'on_answer_vote_check', null), (35, 'poll_types.sql', 'pub', 'poll_answer_votes', null),

  (36, 'iban.sql',          'table',  'bank_accounts', null), (36, 'iban.sql', 'table', 'ledger_ibans', null),
  (36, 'iban.sql',          'fn',     'ledger_has', null), (36, 'iban.sql', 'pub', 'ledger_ibans', null),
  (36, 'iban.sql',          'svc',    'ledger_ibans', null),

  (37, 'deleted-preview.sql', 'src', 'my_conversations', 'lm.media_kind'), (37, 'deleted-preview.sql', 'src', 'delete_message', '''deleted'''),

  (38, 'ledger_members.sql', 'fn', 'edit_ledger_participants', null), (38, 'ledger_members.sql', 'fn', 'ledger_balance', null),
  (38, 'ledger_members.sql', 'fn', 'expense_times', null),

  (39, 'conv-defaults.sql', 'def', 'conversations', 'share_history|true'),
  (39, 'media-ttl.sql',     'col',    'conversations', 'media_ttl'), (39, 'media-ttl.sql', 'col', 'messages', 'media_expired_at'),
  (39, 'media-ttl.sql',     'fn',     'set_media_ttl', null), (39, 'media-ttl.sql', 'cron', 'expire-media', null),
  (40, 'crashes.sql',       'table',  'crash_reports', null), (40, 'crashes.sql', 'trg', 'crash_guard', null),
  (40, 'crashes.sql',       'cron',   'crash-cleanup', null), (40, 'crashes.sql', 'con', 'crash_reports_source_check', 'media'),
  (41, 'ratelimit.sql',     'table',  'rate_hits', null), (41, 'ratelimit.sql', 'fn', 'rate_limit', null),
  (41, 'ratelimit.sql',     'trg',    'rate_minute', null), (41, 'ratelimit.sql', 'cron', 'rate-cleanup', null),
  (42, 'tool-created.sql',  'col',    'messages', 'tool_new'), (42, 'tool-created.sql', 'trg', 'zz_on_tool_created', null),
  (42, 'tool-created.sql',  'src',    'my_conversations', 'tool_new'), (42, 'tool-created.sql', 'trg', 'zz_on_tool_deleted', null),
  (43, 'new-users.sql',     'table',  'new_user_alerts', null), (43, 'new-users.sql', 'fn', 'send_new_user_alert', null),
  (43, 'new-users.sql',     'trg',    'on_profile_new_user_alert', null), (43, 'new-users.sql', 'trg', 'on_circle_new_user_alert', null),
  (43, 'new-users.sql',     'cron',   'new-user-alerts', null),
  (44, 'event-notes.sql',   'col',    'events', 'notes'), (44, 'event-notes.sql', 'upd', 'events', 'notes'),
  (44, 'event-notes.sql',   'trg',    'zzz_on_event_autopin', null),
  (44, 'event-notes.sql',   'col',    'events', 'flex'), (44, 'event-notes.sql', 'col', 'event_replies', 'to_time'),
  (44, 'event-notes.sql',   'upd',    'events', 'flex'), (44, 'event-notes.sql', 'src', 'activity_event_reply', 'fmt_span'),
  (44, 'event-notes.sql',   'src',    'fmt_span', 'jusqu'),
  (45, 'expense_shares.sql', 'col', 'expenses', 'split_mode'), (45, 'expense_shares.sql', 'col', 'expenses', 'shares'),
  (45, 'expense_shares.sql', 'fn', 'expense_part', null), (45, 'expense_shares.sql', 'src', 'ledger_balance', 'expense_part'),
  (45, 'expense_shares.sql', 'con', 'expenses_amount_nonzero', '<>'),
  (46, 'housekeeping.sql',  'table',  'housekeeping_log', null), (46, 'housekeeping.sql', 'fn', 'orphan_files', null),
  (46, 'housekeeping.sql',  'fn',     'run_housekeeping', null), (46, 'housekeeping.sql', 'cron', 'housekeeping', null),
  (46, 'housekeeping.sql',  'noexec', 'public.run_housekeeping()', null),
  (47, 'cancel.sql',        'fn',     'cancel_message', null),
  (48, 'tool-quiet.sql',    'def',    'profiles', 'show_tools_default|{}'), (48, 'tool-quiet.sql', 'trg', 'on_message_tool_new', null),
  (48, 'tool-quiet.sql',    'src',    'touch_conversation', 'tool_new'), (48, 'tool-quiet.sql', 'src', 'log_activity', 'when tool_new'),
  (48, 'tool-quiet.sql',    'src',    'log_activity_kv', 'when tool_new'),
  (49, 'poll_vote_modes.sql', 'col',  'polls', 'vote_mode'), (49, 'poll_vote_modes.sql', 'col', 'poll_answer_votes', 'value'),
  (49, 'poll_vote_modes.sql', 'table', 'poll_choice_votes', null), (49, 'poll_vote_modes.sql', 'pub', 'poll_choice_votes', null),
  (49, 'poll_vote_modes.sql', 'trg',  'on_choice_vote_check', null), (49, 'poll_vote_modes.sql', 'trg', 'on_choice_vote_activity', null),
  (49, 'poll_vote_modes.sql', 'trg',  'on_poll_options_changed', null), (49, 'poll_vote_modes.sql', 'src', 'check_answer_vote', 'Pas de note sur ce sondage'),
  (49, 'poll_vote_modes.sql', 'fn',   'move_choice_votes', null),
  (50, 'list_members.sql',  'fn',     'edit_list_participants', null),
  (51, 'widget.sql',        'table',  'widget_tokens', null), (51, 'widget.sql', 'fn', 'widget_link', null),
  (51, 'widget.sql',        'fn',     'widget_unlink', null), (51, 'widget.sql', 'anonexec', 'public.widget_events(text, date)', null),
  (51, 'widget.sql',        'col',    'widget_tokens', 'lists'), (51, 'widget.sql', 'fn', 'widget_allow_list', null),
  (51, 'widget.sql',        'anonexec', 'public.widget_lists(text)', null), (51, 'widget.sql', 'anonexec', 'public.widget_check(text, bigint, boolean)', null),
  (51, 'widget.sql',        'src',    'widget_events', 'birthdays'),
  (52, 'birthdays.sql',     'table',  'birthdays', null), (52, 'birthdays.sql', 'con', 'birthdays_date_check', 'make_date'),
  (52, 'birthdays.sql',     'svc',    'birthdays', null),
  (53, 'list_photos.sql',   'table',  'list_photos', null), (53, 'list_photos.sql', 'svc', 'list_photos', null),
  (53, 'list_photos.sql',   'trg',    'list_photos_guard', null), (53, 'list_photos.sql', 'trg', 'on_list_photos_deleted', null),
  (53, 'list_photos.sql',   'pub',    'list_photos', null), (53, 'list_photos.sql', 'src', 'orphan_files', 'list_photos'),
  (54, 'event-reminders.sql', 'table', 'event_reminders', null), (54, 'event-reminders.sql', 'col', 'reminders', 'event_id'),
  (54, 'event-reminders.sql', 'fn', 'queue_event_reminders', null), (54, 'event-reminders.sql', 'cron', 'event-reminders', null),
  (54, 'event-reminders.sql', 'noexec', 'public.queue_event_reminders(timestamp with time zone)', null),
  (54, 'event-reminders.sql', 'noexec', 'public.event_starts_on(date, text, date, date)', null),
  (55, 'notifs.sql',        'trg',    'on_reaction_push', null), (55, 'notifs.sql', 'fn', 'unread_counts', null),
  (55, 'notifs.sql',        'noexec', 'public.notif_read(uuid, uuid, timestamp with time zone)', null),
  (55, 'notifs.sql',        'noexec', 'public.notif_reply(uuid, uuid, integer, uuid, text, timestamp with time zone)', null),
  (56, 'event-birthday.sql', 'col', 'events', 'is_birthday'), (56, 'event-birthday.sql', 'upd', 'events', 'is_birthday'),

  (57, 'announcements.sql', 'table', 'announcements', null), (57, 'announcements.sql', 'table', 'announcement_recipients', null),
  (57, 'announcements.sql', 'bucket', 'announcements', null), (57, 'announcements.sql', 'fn', 'send_announcement', null),
  (57, 'announcements.sql', 'fn', 'admin_users', null), (57, 'announcements.sql', 'fn', 'read_announcements', null),
  (57, 'announcements.sql', 'pub', 'announcement_recipients', null), (57, 'announcements.sql', 'svc', 'announcement_recipients', null),
  (57, 'announcements.sql', 'noexec', 'public.announcement_unused(jsonb)', null),

  (58, 'tool-dm.sql',       'fn',     'tool_dm_cards', null), (58, 'tool-dm.sql', 'trg', 'zz_on_tool_dm', null),
  (58, 'tool-dm.sql',       'trg',    'on_tool_dm_deleted', null), (58, 'tool-dm.sql', 'trg', 'on_event_dm_pin', null),
  (58, 'tool-dm.sql',       'src',    'shares_tool', 'santas'), (58, 'tool-dm.sql', 'src', 'share_tool', 'tool-dm.sql'),
  (58, 'tool-dm.sql',       'noexec', 'public.tool_dm_cards()', null),

  -- contrôles généraux (pas un fichier) : toutes les tables protégées par RLS, aucun compte de test (outils/seed.sql)
  (99, 'contrôles généraux', 'rls', 'public', null), (99, 'contrôles généraux', 'notest', null, null),
  (99, 'contrôles généraux', 'conexec', 'public', null)
),
r as (
  select ordre, fichier, type, a, b, case type
    when 'table' then to_regclass('public.' || a) is not null
    when 'col' then exists (select 1 from information_schema.columns
                            where table_schema = 'public' and table_name = a and column_name = b)
    when 'fn' then exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                           where n.nspname = 'public' and p.proname = a)
    when 'src' then exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                            where n.nspname = 'public' and p.proname = a and p.prosrc ilike '%' || b || '%')
    when 'trg' then exists (select 1 from pg_trigger where tgname = a and not tgisinternal)
    when 'con' then exists (select 1 from pg_constraint where conname = a
                            and pg_get_constraintdef(oid) ilike '%' || b || '%')
    when 'def' then exists (select 1 from information_schema.columns
                            where table_schema = 'public' and table_name = a and column_name = split_part(b, '|', 1)
                            and column_default ilike '%' || split_part(b, '|', 2) || '%')
    when 'nofk' then not exists (select 1 from pg_constraint where conname = a)
    when 'bucket' then exists (select 1 from storage.buckets where id = a)
    when 'cron' then case when to_regclass('cron.job') is null then false
                     else (xpath('/row/n/text()', query_to_xml(
                            format('select count(*) n from cron.job where jobname = %L', a), false, true, '')))[1]::text::int > 0 end
    when 'pub' then exists (select 1 from pg_publication_tables
                            where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = a)
    when 'pol' then exists (select 1 from pg_policies where schemaname = 'public' and tablename = a
                            and policyname = split_part(b, '|', 1)
                            and coalesce(with_check, '') ilike '%' || split_part(b, '|', 2) || '%')
    when 'upd' then case when to_regclass('public.' || a) is null then false
                    else has_column_privilege('authenticated', 'public.' || a, b, 'UPDATE') end
    when 'svc' then case when to_regclass('public.' || a) is null then null  -- table absente : rien à vérifier
                    else has_table_privilege('service_role', 'public.' || a, 'SELECT') end
    when 'noupd' then case when to_regclass('public.' || a) is null then null
                      else not has_table_privilege('authenticated', 'public.' || a, 'UPDATE') end
    when 'noexec' then case when to_regprocedure(a) is null then null
                       else not has_function_privilege('authenticated', a, 'EXECUTE') end
    when 'anonexec' then case when to_regprocedure(a) is null then false else has_function_privilege('anon', a, 'EXECUTE') end
    when 'mime' then exists (select 1 from storage.buckets where id = a and b = any(allowed_mime_types))
    -- aucune fonction de l'appli appelable sans compte (rôle anon)
    when 'rls' then not exists (select 1 from pg_class t join pg_namespace n on n.oid = t.relnamespace
                       where n.nspname = a and t.relkind = 'r' and not t.relrowsecurity)
    when 'notest' then not exists (select 1 from auth.users where email like '%@test.leptigrp')
    -- fonction utilisée par une contrainte : sans droit d'appel, tout ajout dans la table échoue
    when 'conexec' then not exists (select 1 from pg_constraint k
                       join pg_depend d on d.classid = 'pg_constraint'::regclass and d.objid = k.oid and d.refclassid = 'pg_proc'::regclass
                       join pg_proc p on p.oid = d.refobjid join pg_namespace n on n.oid = p.pronamespace
                       where n.nspname = a and k.contype = 'c' and not has_function_privilege('authenticated', p.oid, 'EXECUTE'))
    when 'noanon' then not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                       where n.nspname = a and p.prokind in ('f', 'p') and has_function_privilege('anon', p.oid, 'EXECUTE')
                         and p.proname not in ('widget_events', 'widget_lists', 'widget_check')  -- widget.sql : protégées par leur jeton
                         and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e'))
  end as ok
  from c
)
select ordre,
       fichier,
       case when bool_and(ok) is not false then '✅ OK'
            when bool_or(ok) then '⚠️ PARTIEL'
            else '❌ MANQUANT' end as etat,
       string_agg(distinct case when ok is false then
         case type
           when 'col' then a || '.' || b
           when 'src' then a || '() pas à jour'
           when 'con' then a || ' pas à jour'
           when 'nofk' then a || ' encore là'
           when 'def' then 'défaut de ' || a || '.' || split_part(b, '|', 1)
           when 'noupd' then a || ' modifiable en entier'
           when 'noexec' then a || ' appelable'
           when 'anonexec' then a || ' non appelable par le widget'
           when 'mime' then 'bucket ' || a || ' accepte tous les types'
           when 'noanon' then 'fonctions appelables sans compte'
           when 'rls' then 'tables sans RLS : ' || (select string_agg(t.relname, ' ') from pg_class t join pg_namespace n on n.oid = t.relnamespace
                       where n.nspname = a and t.relkind = 'r' and not t.relrowsecurity)
           when 'conexec' then 'contrainte avec une fonction interdite aux comptes (ajout impossible)'
           when 'notest' then 'comptes de test @test.leptigrp présents (outils/seed.sql) : les supprimer'
           when 'upd' then a || '.' || b || ' non modifiable'
           when 'svc' then 'service_role sans accès à ' || a
           when 'pol' then 'policy « ' || split_part(b, '|', 1) || ' » pas à jour'
           else type || ' ' || a end
         end, ', ') as manque
from r
group by ordre, fichier
order by ordre;
