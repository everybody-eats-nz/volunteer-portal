-- Points every saved file address at the new storage.
--
-- Files keep the same bucket and path, so only the start of each address
-- changes. This looks through every text and JSON column in the database
-- rather than a list of the known ones, because addresses also sit inside
-- announcements, chat history and saved snapshots.
--
--   psql "$DATABASE_URL" -v old=https://<project>.supabase.co \
--        -v new=https://<files domain> -f rewrite-file-urls.sql
--
-- That only counts what would change. Add -v apply=yes to change it. Swap
-- old and new, with -v reverse=yes, to put the Supabase addresses back.

\set ON_ERROR_STOP on
\if :{?old} \else \echo 'Pass -v old=...' \quit \endif
\if :{?new} \else \echo 'Pass -v new=...' \quit \endif
\if :{?apply} \else \set apply no \endif
\if :{?reverse} \else \set reverse no \endif

begin;

select set_config('move.apply', :'apply', true),
       set_config('move.from', rtrim(:'old', '/')
         || case when :'reverse' = 'yes' then '/' else '/storage/v1/object/public/' end, true) as "from",
       set_config('move.to', rtrim(:'new', '/')
         || case when :'reverse' = 'yes' then '/storage/v1/object/public/' else '/' end, true) as "to"
\gset move_

\echo 'From:' :move_from
\echo 'To:  ' :move_to

create temp table file_url_changes (place text, changed bigint, other_supabase bigint) on commit drop;

do $$
declare
  col record;
  prefix text := current_setting('move.from');
  replacement text := current_setting('move.to');
  buckets text[] := array['resource-hub', 'profile-photos', 'van-odometer'];
  matches text;
  rewritten text;
  hits bigint;
  others bigint;
begin
  if prefix !~ '^https://[^/]+/' or replacement !~ '^https://[^/]+/' then
    raise exception 'old and new must both start with https://';
  end if;

  for col in
    select c.table_name, c.column_name, format_type(a.atttypid, a.atttypmod) as type
      from information_schema.columns c
      join information_schema.tables t using (table_schema, table_name)
      join pg_attribute a on a.attname = c.column_name
       and a.attrelid = format('%I.%I', c.table_schema, c.table_name)::regclass
     where c.table_schema = 'public'
       and t.table_type = 'BASE TABLE'
       and c.table_name <> '_prisma_migrations'
       and format_type(a.atttypid, null) in
           ('text', 'character varying', 'json', 'jsonb', 'text[]', 'character varying[]', 'jsonb[]', 'json[]')
     order by 1, 2
  loop
    -- Only our own buckets: anything else on that address isn't a copied file.
    rewritten := format('%I::text', col.column_name);
    matches := 'false';
    for i in 1 .. array_length(buckets, 1) loop
      matches := format('%s or strpos(%I::text, %L) > 0',
        matches, col.column_name, prefix || buckets[i] || '/');
      rewritten := format('replace(%s, %L, %L)',
        rewritten, prefix || buckets[i] || '/', replacement || buckets[i] || '/');
    end loop;

    if current_setting('move.apply') = 'yes' then
      execute format('update public.%I set %I = (%s)::%s where %s',
        col.table_name, col.column_name, rewritten, col.type, matches);
      get diagnostics hits = row_count;
    else
      execute format('select count(*) from public.%I where %s',
        col.table_name, matches) into hits;
    end if;

    -- Supabase file addresses this run doesn't cover, like an older project's.
    execute format('select count(*) from public.%I where %I::text like %L and strpos(%I::text, %L) = 0 and not (%s)',
      col.table_name, col.column_name, '%.supabase.co/storage/%',
      col.column_name, replacement, matches) into others;

    if hits > 0 or others > 0 then
      insert into file_url_changes values
        (col.table_name || '.' || col.column_name, hits, others);
    end if;
  end loop;
end $$;

select place as "Column", changed as "Rows",
       other_supabase as "Rows with other Supabase addresses"
  from file_url_changes order by place;

commit;

select :'apply' = 'yes' as applied \gset
\if :applied
  \echo 'Changed. Run again without apply to confirm nothing is left.'
\else
  \echo 'Nothing changed: this only counted. Add -v apply=yes to change them.'
\endif
