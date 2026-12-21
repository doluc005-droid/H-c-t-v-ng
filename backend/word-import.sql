create table if not exists public.word_imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null,
  lang text not null default 'en' check (lang = 'en'),
  word text not null,
  word_key text not null,
  data jsonb not null default '{}'::jsonb,
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'retry', 'failed', 'completed', 'cancelled')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz,
  lease_token uuid,
  lease_until timestamptz,
  card_id uuid,
  last_error_code text,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_id)
);
create unique index if not exists word_imports_active_term_uidx
  on public.word_imports (user_id, lang, word_key)
  where status in ('queued', 'processing', 'retry', 'failed');
create index if not exists word_imports_due_idx
  on public.word_imports (next_attempt_at, created_at)
  where status in ('queued', 'retry');
create index if not exists word_imports_user_created_idx
  on public.word_imports (user_id, created_at desc);
alter table public.word_imports enable row level security;
revoke all on public.word_imports from public, anon;
grant select on public.word_imports to authenticated;
drop policy if exists "word imports owner read" on public.word_imports;
create policy "word imports owner read" on public.word_imports
  for select to authenticated using ((select auth.uid()) = user_id);

create table if not exists private.word_import_worker_secret (
  singleton boolean primary key default true check (singleton),
  secret text not null,
  secret_hash text not null,
  created_at timestamptz not null default now()
);
revoke all on private.word_import_worker_secret from public, anon, authenticated, service_role;
do $$
declare worker_secret text;
begin
  if not exists (select 1 from private.word_import_worker_secret where singleton) then
    worker_secret := encode(extensions.gen_random_bytes(32), 'hex');
    insert into private.word_import_worker_secret (singleton, secret, secret_hash)
    values (true, worker_secret, encode(extensions.digest(convert_to(worker_secret, 'UTF8'), 'sha256'), 'hex'))
    on conflict (singleton) do nothing;
  end if;
end;
$$;

create or replace function public.capture_word_import(p_client_id uuid, p_word text, p_lang text default 'en')
returns jsonb language plpgsql security definer set search_path = pg_catalog, private
as $$
declare
  owner_id uuid := auth.uid(); clean_word text; word_key_value text;
  existing_import public.word_imports%rowtype; existing_card public.vocab%rowtype;
  lexicon_row private.lexicon_en_vi%rowtype; import_id uuid := gen_random_uuid();
  card_data jsonb; inserted_id uuid;
begin
  if owner_id is null then raise exception 'authentication required' using errcode = '28000'; end if;
  if p_lang is distinct from 'en' or p_client_id is null then raise exception 'invalid import request' using errcode = '22023'; end if;
  clean_word := btrim(coalesce(p_word, ''));
  word_key_value := lower(normalize(clean_word, NFC));
  if length(clean_word) < 1 or length(clean_word) > 120 or word_key_value !~ '^[[:alpha:]][[:alpha:]''’-]*$' then
    raise exception 'enter one English word' using errcode = '22023';
  end if;
  select * into existing_import from public.word_imports where user_id = owner_id and client_id = p_client_id;
  if found then
    if existing_import.word_key <> word_key_value then raise exception 'client request id already used' using errcode = '22023'; end if;
    return jsonb_build_object('request', to_jsonb(existing_import), 'status', existing_import.status);
  end if;
  select * into existing_card from public.vocab where user_id = owner_id and lang = 'en' and word = word_key_value;
  if found then return jsonb_build_object('status', 'duplicate', 'card_id', existing_card.id, 'card', existing_card.data); end if;
  select * into existing_import from public.word_imports
  where user_id = owner_id and lang = 'en' and word_key = word_key_value
    and status in ('queued', 'processing', 'retry', 'failed') for update;
  if found then return jsonb_build_object('request', to_jsonb(existing_import), 'status', existing_import.status); end if;

  select * into lexicon_row from private.lexicon_en_vi where word_key = word_key_value;
  card_data := jsonb_build_object(
    'id', import_id, 'word', clean_word, 'lang', 'en', 'ipa', '', 'pos', '', 'meaning', '',
    'definition', '', 'example', '', 'translation', '', 'level', '', 'last_review', null, 'due_at', null,
    'interval_days', 0, 'stability', 0, 'successes', 0, 'lapses', 0, 'history', '[]'::jsonb
  );
  if found then card_data := card_data || lexicon_row.fields || jsonb_build_object('source', lexicon_row.source); end if;
  card_data := card_data || jsonb_build_object('id', import_id, 'word', clean_word, 'lang', 'en');
  insert into public.word_imports (id, user_id, client_id, lang, word, word_key, data, status, next_attempt_at)
  values (import_id, owner_id, p_client_id, 'en', clean_word, word_key_value, card_data, 'queued', now());

  if length(btrim(coalesce(card_data->>'meaning', ''))) > 0 and
     length(btrim(coalesce(card_data->>'ipa', ''))) > 0 and
     length(btrim(coalesce(card_data->>'example', ''))) > 0 and
     left(btrim(card_data->>'example'), 1) ~ '^[A-Z0-9]$' and
     right(btrim(card_data->>'example'), 1) in ('.', '!', '?') and
     cardinality(regexp_split_to_array(btrim(card_data->>'example'), '\s+')) >= 3 then
    insert into public.vocab (user_id, id, word, lang, data, updated_at)
    values (owner_id, import_id, word_key_value, 'en', card_data, now())
    on conflict (user_id, lang, word) do nothing returning id into inserted_id;
    if inserted_id is null then
      select id into inserted_id from public.vocab where user_id = owner_id and lang = 'en' and word = word_key_value;
    end if;
    update public.word_imports set status = 'completed', card_id = inserted_id, updated_at = now() where id = import_id;
    select * into existing_card from public.vocab where user_id = owner_id and id = inserted_id;
    return jsonb_build_object('request_id', import_id, 'status', 'completed', 'card_id', inserted_id, 'card', existing_card.data);
  end if;
  return jsonb_build_object('request_id', import_id, 'status', 'queued', 'data', card_data);
exception when unique_violation then
  select * into existing_import from public.word_imports where user_id = owner_id and word_key = word_key_value
    and status in ('queued', 'processing', 'retry', 'failed');
  if found then return jsonb_build_object('request', to_jsonb(existing_import), 'status', existing_import.status); end if;
  select * into existing_card from public.vocab where user_id = owner_id and lang = 'en' and word = word_key_value;
  if found then return jsonb_build_object('status', 'duplicate', 'card_id', existing_card.id, 'card', existing_card.data); end if;
  raise;
end;
$$;
revoke all on function public.capture_word_import(uuid, text, text) from public, anon;
grant execute on function public.capture_word_import(uuid, text, text) to authenticated;

create or replace function public.manage_word_import(p_import_id uuid, p_action text, p_word text default null, p_fields jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, private
as $$
declare
  owner_id uuid := auth.uid(); import_row public.word_imports%rowtype; card_row public.vocab%rowtype;
  lexicon_row private.lexicon_en_vi%rowtype; clean_word text; word_key_value text;
  merged_data jsonb; safe_fields jsonb := '{}'::jsonb; card_data jsonb; inserted_id uuid; field_name text;
begin
  if owner_id is null then raise exception 'authentication required' using errcode = '28000'; end if;
  select * into import_row from public.word_imports where id = p_import_id and user_id = owner_id for update;
  if not found then raise exception 'import not found' using errcode = 'P0002'; end if;
  if p_action = 'remove' then
    if import_row.status = 'completed' then raise exception 'word already completed' using errcode = '22023'; end if;
    update public.word_imports set status = 'cancelled', lease_token = null, lease_until = null, next_attempt_at = null, updated_at = now() where id = import_row.id;
    return jsonb_build_object('status', 'cancelled', 'request_id', import_row.id);
  elsif p_action = 'resume' then
    if import_row.status not in ('failed', 'retry') then raise exception 'request cannot resume' using errcode = '22023'; end if;
    update public.word_imports set status = 'queued', next_attempt_at = now(), lease_token = null, lease_until = null,
      last_error_code = null, last_error = null, updated_at = now() where id = import_row.id;
    return jsonb_build_object('status', 'queued', 'request_id', import_row.id);
  elsif p_action = 'correct-word' then
    if import_row.status not in ('queued', 'processing', 'retry', 'failed') then raise exception 'request is no longer pending' using errcode = '22023'; end if;
    clean_word := btrim(coalesce(p_word, '')); word_key_value := lower(normalize(clean_word, NFC));
    if length(clean_word) < 1 or length(clean_word) > 120 or word_key_value !~ '^[[:alpha:]][[:alpha:]''’-]*$' then
      raise exception 'enter one English word' using errcode = '22023';
    end if;
    select * into card_row from public.vocab where user_id = owner_id and lang = 'en' and word = word_key_value;
    if found
      then update public.word_imports set status = 'cancelled', card_id = card_row.id, lease_token = null, lease_until = null, next_attempt_at = null, updated_at = now() where id = import_row.id;
      return jsonb_build_object('status', 'duplicate', 'card_id', card_row.id, 'card', card_row.data);
    end if;
    select * into lexicon_row from private.lexicon_en_vi where word_key = word_key_value;
    merged_data := jsonb_set(import_row.data, '{word}', to_jsonb(clean_word), true);
    if found then
      merged_data := merged_data || jsonb_build_object('source', lexicon_row.source);
      foreach field_name in array array['ipa','pos','meaning','definition','example','translation','level'] loop
        if length(btrim(coalesce(merged_data->>field_name, ''))) = 0 and length(btrim(coalesce(lexicon_row.fields->>field_name, ''))) > 0 then
          merged_data := jsonb_set(merged_data, array[field_name], to_jsonb(lexicon_row.fields->>field_name), true);
        end if;
      end loop;
    end if;
    update public.word_imports set word = clean_word, word_key = word_key_value, data = merged_data,
      status = 'queued', attempts = 0, next_attempt_at = now(), lease_token = null, lease_until = null,
      last_error_code = null, last_error = null, updated_at = now() where id = import_row.id;
    return jsonb_build_object('status', 'queued', 'request_id', import_row.id, 'data', merged_data);
  elsif p_action = 'complete-manually' then
    if import_row.status in ('completed', 'cancelled') then raise exception 'request is no longer pending' using errcode = '22023'; end if;
    if jsonb_typeof(coalesce(p_fields, '{}'::jsonb)) <> 'object' then raise exception 'invalid fields' using errcode = '22023'; end if;
    foreach field_name in array array['ipa','pos','meaning','definition','example','translation','level'] loop
      if p_fields ? field_name then safe_fields := safe_fields || jsonb_build_object(field_name, left(btrim(coalesce(p_fields->>field_name, '')), 500)); end if;
    end loop;
    clean_word := coalesce(nullif(btrim(p_word), ''), nullif(btrim(p_fields->>'word'), ''), import_row.word);
    word_key_value := lower(normalize(clean_word, NFC));
    if length(clean_word) < 1 or length(clean_word) > 120 or word_key_value !~ '^[[:alpha:]][[:alpha:]''’-]*$' then raise exception 'enter one English word' using errcode = '22023'; end if;
    merged_data := import_row.data || safe_fields || jsonb_build_object('word', clean_word, 'lang', 'en');
    if length(btrim(coalesce(merged_data->>'meaning', ''))) = 0 then raise exception 'Vietnamese meaning is required' using errcode = '22023'; end if;
    select * into card_row from public.vocab where user_id = owner_id and lang = 'en' and word = word_key_value;
    if found
      then update public.word_imports set status = 'cancelled', card_id = card_row.id, lease_token = null, lease_until = null, next_attempt_at = null, updated_at = now() where id = import_row.id;
      return jsonb_build_object('status', 'duplicate', 'card_id', card_row.id, 'card', card_row.data);
    end if;
    card_data := jsonb_build_object('id', import_row.id, 'word', clean_word, 'lang', 'en', 'last_review', null, 'due_at', null,
      'interval_days', 0, 'stability', 0, 'successes', 0, 'lapses', 0, 'history', '[]'::jsonb) || merged_data;
    card_data := card_data || jsonb_build_object('id', import_row.id, 'word', clean_word, 'lang', 'en');
    insert into public.vocab (user_id, id, word, lang, data, updated_at)
    values (owner_id, import_row.id, word_key_value, 'en', card_data, now())
    on conflict (user_id, lang, word) do nothing returning id into inserted_id;
    if inserted_id is null then select id into inserted_id from public.vocab where user_id = owner_id and lang = 'en' and word = word_key_value; end if;
    select * into card_row from public.vocab where user_id = owner_id and id = inserted_id;
    update public.word_imports set word = clean_word, word_key = word_key_value, data = card_row.data,
      status = 'completed', card_id = inserted_id, lease_token = null, lease_until = null, next_attempt_at = null,
      last_error_code = null, last_error = null, updated_at = now() where id = import_row.id;
    return jsonb_build_object('status', 'completed', 'card_id', inserted_id, 'card', card_row.data);
  end if;
  raise exception 'unsupported import action' using errcode = '22023';
end;
$$;
revoke all on function public.manage_word_import(uuid, text, text, jsonb) from public, anon;
grant execute on function public.manage_word_import(uuid, text, text, jsonb) to authenticated;

create or replace function public.verify_word_import_worker_token(p_token text)
returns boolean language plpgsql stable security definer set search_path = pg_catalog, private
as $$
declare expected_hash text;
begin
  if auth.role() <> 'service_role' then return false; end if;
  select secret_hash into expected_hash from private.word_import_worker_secret where singleton;
  return expected_hash is not null and p_token is not null and
    expected_hash = encode(extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex');
end;
$$;
revoke all on function public.verify_word_import_worker_token(text) from public, anon, authenticated;
grant execute on function public.verify_word_import_worker_token(text) to service_role;

create or replace function public.claim_word_import_jobs(p_limit integer default 3)
returns table (id uuid, user_id uuid, word text, lang text, data jsonb, lease_token uuid, attempts integer)
language plpgsql security definer set search_path = pg_catalog, private
as $$
begin
  if auth.role() <> 'service_role' then raise exception 'worker only' using errcode = '42501'; end if;
  return query
  with candidates as (
    select job.id from public.word_imports as job
    where (job.status in ('queued', 'retry') and coalesce(job.next_attempt_at, now()) <= now())
       or (job.status = 'processing' and job.lease_until < now())
    order by job.created_at for update skip locked
    limit least(greatest(coalesce(p_limit, 1), 1), 3)
  )
  update public.word_imports as job
  set status = 'processing', attempts = job.attempts + 1,
      lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes', updated_at = now()
  from candidates where job.id = candidates.id
  returning job.id, job.user_id, job.word, job.lang, job.data, job.lease_token, job.attempts;
end;
$$;
revoke all on function public.claim_word_import_jobs(integer) from public, anon, authenticated;
grant execute on function public.claim_word_import_jobs(integer) to service_role;

create or replace function public.complete_word_import_job(
  p_import_id uuid, p_lease_token uuid, p_result jsonb default null,
  p_error_code text default null, p_error text default null, p_retry_after_ms bigint default null
)
returns jsonb language plpgsql security definer set search_path = pg_catalog, private
as $$
declare
  import_row public.word_imports%rowtype; card_row public.vocab%rowtype;
  merged_data jsonb; card_data jsonb; inserted_id uuid; field_name text; retry_delay bigint;
begin
  if auth.role() <> 'service_role' then raise exception 'worker only' using errcode = '42501'; end if;
  select * into import_row from public.word_imports
  where id = p_import_id and status = 'processing' and lease_token = p_lease_token for update;
  if not found then return jsonb_build_object('applied', false, 'reason', 'stale lease'); end if;
  merged_data := import_row.data;
  if jsonb_typeof(p_result) = 'object' then
    foreach field_name in array array['ipa','pos','meaning','definition','example','translation','level'] loop
      if length(btrim(coalesce(merged_data->>field_name, ''))) = 0 and length(btrim(coalesce(p_result->>field_name, ''))) > 0 then
        merged_data := jsonb_set(merged_data, array[field_name], to_jsonb(left(btrim(p_result->>field_name), 500)), true);
      end if;
    end loop;
  end if;
  if length(btrim(coalesce(merged_data->>'meaning', ''))) > 0 and
     length(btrim(coalesce(merged_data->>'ipa', ''))) > 0 and
     length(btrim(coalesce(merged_data->>'example', ''))) > 0 and
     left(btrim(merged_data->>'example'), 1) ~ '^[A-Z0-9]$' and
     right(btrim(merged_data->>'example'), 1) in ('.', '!', '?') and
     cardinality(regexp_split_to_array(btrim(merged_data->>'example'), '\s+')) >= 3 then
    card_data := jsonb_build_object('id', import_row.id, 'word', import_row.word, 'lang', 'en',
      'last_review', null, 'due_at', null, 'interval_days', 0, 'stability', 0,
      'successes', 0, 'lapses', 0, 'history', '[]'::jsonb) || merged_data;
    card_data := card_data || jsonb_build_object('id', import_row.id, 'word', import_row.word, 'lang', 'en');
    insert into public.vocab (user_id, id, word, lang, data, updated_at)
    values (import_row.user_id, import_row.id, import_row.word_key, 'en', card_data, now())
    on conflict (user_id, lang, word) do nothing returning id into inserted_id;
    if inserted_id is null then select id into inserted_id from public.vocab
      where user_id = import_row.user_id and lang = 'en' and word = import_row.word_key; end if;
    select * into card_row from public.vocab where user_id = import_row.user_id and id = inserted_id;
    update public.word_imports set data = card_row.data, status = 'completed', card_id = inserted_id,
      next_attempt_at = null, lease_token = null, lease_until = null, last_error_code = null,
      last_error = null, updated_at = now() where id = import_row.id;
    return jsonb_build_object('applied', true, 'status', 'completed', 'card_id', inserted_id);
  end if;
  retry_delay := case
    when p_error_code = 'QUOTA_DAILY' and coalesce(p_retry_after_ms, 0) <= 0 then 43200000
    when coalesce(p_retry_after_ms, 0) > 0 then least(86400000, greatest(1000, p_retry_after_ms))
    when import_row.attempts <= 1 then 15000
    when import_row.attempts = 2 then 60000
    when import_row.attempts = 3 then 300000
    when import_row.attempts = 4 then 900000 else 3600000
  end;
  if p_error_code in ('RATE_SHORT','RATE_UNKNOWN','QUOTA_DAILY','PROVIDER_BUSY','UPSTREAM_TIMEOUT','EDGE_LIMIT','BOOT_ERROR','AI_RUNTIME','NETWORK_ERROR') then
    update public.word_imports set data = merged_data, status = 'retry',
      next_attempt_at = now() + retry_delay * interval '1 millisecond', lease_token = null, lease_until = null,
      last_error_code = left(coalesce(p_error_code, 'AI_RUNTIME'), 80),
      last_error = left(regexp_replace(coalesce(p_error, 'AI tạm thời chưa phản hồi.'), '\s+', ' ', 'g'), 500), updated_at = now()
    where id = import_row.id;
    return jsonb_build_object('applied', true, 'status', 'retry', 'retry_after_ms', retry_delay);
  end if;
  update public.word_imports set data = merged_data, status = 'failed', next_attempt_at = null,
    lease_token = null, lease_until = null, last_error_code = left(coalesce(p_error_code, 'AI_RESPONSE_INVALID'), 80),
    last_error = left(regexp_replace(coalesce(p_error, 'Gemini chưa trả đủ nội dung.'), '\s+', ' ', 'g'), 500), updated_at = now()
  where id = import_row.id;
  return jsonb_build_object('applied', true, 'status', 'failed');
end;
$$;
revoke all on function public.complete_word_import_job(uuid, uuid, jsonb, text, text, bigint) from public, anon, authenticated;
grant execute on function public.complete_word_import_job(uuid, uuid, jsonb, text, text, bigint) to service_role;
