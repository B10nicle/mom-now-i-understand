begin;
-- New revisions only: existing question rows, answers and snapshots remain unchanged.
-- Correct-answer metadata is copied on the server, not embedded in this migration.
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at)
select q.language_pack,q.content_key,2,q.round,q.difficulty,q.prompt,
  (select jsonb_agg(case
    when q.content_key='r4-snail-tea' and opt->>'label'='Улитка разлил чай'
      then jsonb_set(opt,'{label}',to_jsonb('Улитка разлила чай'::text))
    when q.content_key='r4-hedgehog-umbrella' and opt->>'text'='Вожык нясе парасон'
      then jsonb_set(jsonb_set(opt,'{text}',to_jsonb('Вожык рамантуе парасон'::text)),'{label}',to_jsonb('Ёжик ремонтирует зонт'::text))
    when q.content_key='r4-frog-umbrella' and opt->>'text'='Жаба нясе парасон'
      then jsonb_set(jsonb_set(opt,'{text}',to_jsonb('Жаба рамантуе парасон'::text)),'{label}',to_jsonb('Лягушка ремонтирует зонт'::text))
    else opt end order by ord)
   from jsonb_array_elements(q.options) with ordinality as x(opt,ord)),
  q.correct_slot,'DRAFT',null,null,null
from public.questions q
where q.language_pack='be-ru' and q.content_key in ('r4-snail-tea','r4-hedgehog-umbrella','r4-frog-umbrella') and q.content_version=1
on conflict(language_pack,content_key,content_version) do nothing;
commit;
