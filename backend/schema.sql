create table if not exists public.vocab (
 user_id uuid not null references auth.users(id) on delete cascade,
 id uuid not null,
 word text not null,
 lang text not null default 'en',
 data jsonb not null,
 updated_at timestamptz not null default now(),
 primary key (user_id,id),
 unique (user_id,lang,word)
);
alter table public.vocab enable row level security;
revoke all on public.vocab from anon;
grant select, insert, update, delete on public.vocab to authenticated;
drop policy if exists "owner only" on public.vocab;
create policy "owner only" on public.vocab for all to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
