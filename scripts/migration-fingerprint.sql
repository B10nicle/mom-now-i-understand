-- Read-only semantic fingerprint of application objects, not managed Auth/Storage.
begin read only;
set local search_path=pg_catalog;
set local statement_timeout='60s';
with app_relations as (
 select c.*,n.nspname from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname in ('public','game_private') and c.relkind in ('r','p','v','m')
 and not exists(select 1 from pg_depend d where d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype='e')
), app_functions as (
 select p.*,n.nspname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('public','game_private')
 and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
)
select jsonb_build_object(
 'schema',jsonb_build_object(
  'relations',coalesce((select jsonb_object_agg(nspname||'.'||relname,jsonb_build_object(
   'kind',relkind,'rls',relrowsecurity,'forceRls',relforcerowsecurity,
   'view',case when relkind in ('v','m') then pg_get_viewdef(oid,false) end,
   'options',coalesce((select jsonb_agg(x order by x) from unnest(reloptions) x),'[]'::jsonb),
   'columns',(select jsonb_agg(jsonb_build_object(
     'name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'notNull',a.attnotnull,
     'identity',a.attidentity,'generated',a.attgenerated,'default',pg_get_expr(d.adbin,d.adrelid),
     'access',(select jsonb_object_agg(role,jsonb_build_array(
       has_column_privilege(role,c.oid,a.attname,'SELECT'),has_column_privilege(role,c.oid,a.attname,'INSERT'),
       has_column_privilege(role,c.oid,a.attname,'UPDATE'),has_column_privilege(role,c.oid,a.attname,'REFERENCES')))
       from unnest(array['anon','authenticated']) role)) order by a.attnum)
     from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
     where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped),
   'constraints',coalesce((select jsonb_object_agg(conname,jsonb_build_object('definition',pg_get_constraintdef(oid,false),
     'validated',convalidated,'deferrable',condeferrable,'deferred',condeferred)) from pg_constraint where conrelid=c.oid),'{}'::jsonb),
   'indexes',coalesce((select jsonb_agg(pg_get_indexdef(indexrelid) order by pg_get_indexdef(indexrelid)) from pg_index where indrelid=c.oid),'[]'::jsonb),
   'triggers',coalesce((select jsonb_object_agg(tgname,jsonb_build_object('definition',pg_get_triggerdef(oid,false),'enabled',tgenabled))
     from pg_trigger where tgrelid=c.oid and not tgisinternal),'{}'::jsonb),
   'policies',coalesce((select jsonb_object_agg(polname,jsonb_build_object('command',polcmd,'permissive',polpermissive,
     'roles',(select jsonb_agg(case when r=0 then 'PUBLIC' else pg_get_userbyid(r) end order by r) from unnest(polroles) r),
     'using',pg_get_expr(polqual,polrelid),'check',pg_get_expr(polwithcheck,polrelid))) from pg_policy where polrelid=c.oid),'{}'::jsonb),
   'access',(select jsonb_object_agg(role,jsonb_build_array(
     has_table_privilege(role,c.oid,'SELECT'),has_table_privilege(role,c.oid,'INSERT'),has_table_privilege(role,c.oid,'UPDATE'),
     has_table_privilege(role,c.oid,'DELETE'),has_table_privilege(role,c.oid,'TRUNCATE'),has_table_privilege(role,c.oid,'REFERENCES'),
     has_table_privilege(role,c.oid,'TRIGGER'))) from unnest(array['anon','authenticated']) role)
  )) from app_relations c),'{}'::jsonb),
  'functions',coalesce((select jsonb_object_agg(nspname||'.'||proname||'('||pg_get_function_identity_arguments(oid)||')',jsonb_build_object(
    'arguments',pg_get_function_arguments(oid),'result',pg_get_function_result(oid),'body',replace(prosrc,E'\r\n',E'\n'),
    'language',(select lanname from pg_language where oid=prolang),'kind',prokind,'volatility',provolatile,
    'securityDefiner',prosecdef,'strict',proisstrict,'leakproof',proleakproof,'parallel',proparallel,
    'config',coalesce((select jsonb_agg(x order by x) from unnest(proconfig) x),'[]'::jsonb),
    'access',(select jsonb_object_agg(role,has_function_privilege(role,p.oid,'EXECUTE')) from unnest(array['anon','authenticated']) role)
  )) from app_functions p),'{}'::jsonb),
  'privateSchemaAccess',(select jsonb_object_agg(role,has_schema_privilege(role,'game_private','USAGE')) from unnest(array['anon','authenticated']) role),
  'roomSignalsPublished',exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='room_signals')
 ),
 'data006Valid',not exists(
   select 1 from public.questions q where q.language_pack='be-ru' and q.content_version=1
   and q.content_key in ('r4-snail-tea','r4-hedgehog-umbrella','r4-frog-umbrella')
   and not exists(select 1 from public.questions corrected where corrected.language_pack=q.language_pack
    and corrected.content_key=q.content_key and corrected.content_version=2
    and corrected.round=q.round and corrected.difficulty=q.difficulty and corrected.prompt=q.prompt and corrected.correct_slot=q.correct_slot
    and corrected.options=(select jsonb_agg(case
      when q.content_key='r4-snail-tea' and opt->>'label'='Улитка разлил чай'
       then jsonb_set(opt,'{label}',to_jsonb('Улитка разлила чай'::text))
      when q.content_key='r4-hedgehog-umbrella' and opt->>'text'='Вожык нясе парасон'
       then jsonb_set(jsonb_set(opt,'{text}',to_jsonb('Вожык рамантуе парасон'::text)),'{label}',to_jsonb('Ёжик ремонтирует зонт'::text))
      when q.content_key='r4-frog-umbrella' and opt->>'text'='Жаба нясе парасон'
       then jsonb_set(jsonb_set(opt,'{text}',to_jsonb('Жаба рамантуе парасон'::text)),'{label}',to_jsonb('Лягушка ремонтирует зонт'::text))
      else opt end order by ord) from jsonb_array_elements(q.options) with ordinality as x(opt,ord)))
 ),
 'serverMajor',current_setting('server_version_num')::int/10000
);
rollback;
