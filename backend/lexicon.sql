create schema if not exists private;
grant usage on schema private to postgres, service_role;

create table if not exists private.lexicon_en_vi (
  word_key text primary key,
  word text not null,
  fields jsonb not null,
  source jsonb not null,
  updated_at timestamptz not null default now()
);

revoke all on private.lexicon_en_vi from public, anon, authenticated;
grant select, insert, update, delete on private.lexicon_en_vi to service_role;

create or replace function public.lookup_lexicon_en_vi(p_word_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, private
as $$
declare
  normalized_key text;
  result jsonb;
begin
  if auth.uid() is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  normalized_key := lower(normalize(btrim(coalesce(p_word_key, '')), NFC));
  if normalized_key = '' or length(normalized_key) > 120 then
    return null;
  end if;

  select jsonb_build_object(
    'word', lexicon.word,
    'fields', lexicon.fields,
    'source', lexicon.source
  )
  into result
  from private.lexicon_en_vi as lexicon
  where lexicon.word_key = normalized_key;

  return result;
end;
$$;

revoke all on function public.lookup_lexicon_en_vi(text) from public, anon;
grant execute on function public.lookup_lexicon_en_vi(text) to authenticated;
