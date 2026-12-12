-- Run in Supabase SQL Editor for both new and existing projects.
begin;
create table if not exists public.assistant_history (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),
 start_date date not null,
 end_date date not null check (end_date >= start_date),
 question text not null check (char_length(question) between 1 and 400),
 answer text not null check (char_length(answer) between 1 and 16000)
);
create index if not exists assistant_history_owner_recent
 on public.assistant_history(user_id, created_at desc, id desc);
alter table public.assistant_history enable row level security;
revoke all on public.assistant_history from public, anon, authenticated;
grant select, delete on public.assistant_history to authenticated;
grant insert (user_id, start_date, end_date, question, answer)
 on public.assistant_history to authenticated;
drop policy if exists own_assistant_history on public.assistant_history;
create policy own_assistant_history on public.assistant_history for all to authenticated
 using ((select auth.uid()) = user_id)
 with check ((select auth.uid()) = user_id);
commit;
