-- LePtiGrp - les modifs des outils ne s'affichent plus dans le chat (22/12)
-- À lancer après activity-merge.sql, tool-created.sql et conv-defaults.sql. Relançable.
-- Les messages d'activité restent écrits : la fonction push s'en sert pour les notifs du téléphone.
-- Mais ils ne comptent plus comme non lus et ne font plus remonter la conv ; seules la création
-- et la suppression d'un outil (tool_new) comptent encore.

alter table public.profiles alter column show_tools_default set default '{}';
update public.profiles set show_tools_default = '{}' where show_tools_default <> '{}';
update public.members set show_tools = null where show_tools is not null;

create or replace function public.touch_conversation()
returns trigger language plpgsql security definer set search_path = public as $$
begin
if new.kind = 'activity' and not new.tool_new then return new; end if;
update conversations set last_message_at = greatest(last_message_at, new.created_at) where id = new.conversation_id;
return new;
end $$;

drop trigger if exists on_message_tool_new on public.messages;
create trigger on_message_tool_new after update of tool_new on public.messages
for each row when (new.tool_new and not old.tool_new) execute function public.touch_conversation();

-- Base installée avant le 22/12 : même correction que dans activity.sql et activity-merge.sql
do $$
declare f regprocedure; s text;
begin
foreach f in array array['public.log_activity(uuid,text,uuid,text,text)', 'public.log_activity_kv(uuid,text,uuid,text,text,text,text,text)']::regprocedure[] loop
s := pg_get_functiondef(f);
if s not like '%when tool_new%' then
s := replace(s, 'created_at = now()', 'created_at = case when tool_new then created_at else now() end');
s := replace(s, 'update conversations set last_message_at = now() where id = conv;', '');
execute s;
end if;
end loop;
end $$;
