do $$ begin
  if not exists(select 1 from supabase_migrations.schema_migrations where version='001') or
     not exists(select 1 from supabase_migrations.schema_migrations where version='006') then
    raise exception 'Native Supabase migration history was not recorded';
  end if;
  if exists(select version from supabase_migrations.schema_migrations group by version having count(*)>1) then
    raise exception 'Duplicate migration execution was recorded';
  end if;
end $$;
