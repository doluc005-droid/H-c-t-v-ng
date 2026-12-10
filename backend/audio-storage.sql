-- Lexi 1.1: additive migration. Does not modify public.vocab or its rows.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lexi-audio', 'lexi-audio', false, 10485760, array['audio/wav','audio/mpeg'])
on conflict (id) do nothing;

drop policy if exists "lexi audio read own" on storage.objects;
create policy "lexi audio read own" on storage.objects for select to authenticated
using (bucket_id = 'lexi-audio' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "lexi audio insert own" on storage.objects;
create policy "lexi audio insert own" on storage.objects for insert to authenticated
with check (bucket_id = 'lexi-audio' and (storage.foldername(name))[1] = (select auth.uid())::text);
