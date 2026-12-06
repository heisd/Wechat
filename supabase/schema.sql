-- Run once in the Supabase SQL editor.
create table public.conversations (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 name text not null check (char_length(name) between 1 and 100),
 messages jsonb not null check (jsonb_typeof(messages) = 'array'),
 message_count integer not null check (message_count between 1 and 50000),
 created_at timestamptz not null default now()
);
create index conversations_user_created on public.conversations(user_id, created_at desc);
alter table public.conversations enable row level security;
revoke all on public.conversations from anon;
grant select, insert, delete on public.conversations to authenticated;
create policy "Read own conversations" on public.conversations for select to authenticated using ((select auth.uid()) = user_id);
create policy "Insert own conversations" on public.conversations for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Delete own conversations" on public.conversations for delete to authenticated using ((select auth.uid()) = user_id);
