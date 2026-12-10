-- Disposable database only. Verify v2 preserves v1 and its answer mapping.
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status)
select 'be-ru',key,1,4,'MEDIUM','{"image":"test"}'::jsonb,opts::jsonb,3,'DRAFT'
from (values
 ('r4-snail-tea','[{"text":"a"},{"text":"b"},{"text":"c"},{"text":"Слімак разліў гарбату","label":"Улитка разлил чай"}]'),
 ('r4-hedgehog-umbrella','[{"text":"a"},{"text":"Вожык нясе парасон","label":"Ёжик несёт зонт"},{"text":"c"},{"text":"d"}]'),
 ('r4-frog-umbrella','[{"text":"a"},{"text":"b"},{"text":"Жаба нясе парасон","label":"Лягушка несёт зонт"},{"text":"d"}]')
) as v(key,opts);
\ir ../migrations/006_content_review.sql
\ir ../migrations/006_content_review.sql
DO $$ begin
 if (select count(*) from public.questions where content_key in ('r4-snail-tea','r4-hedgehog-umbrella','r4-frog-umbrella'))<>6 then raise exception 'revision is not idempotent'; end if;
 if exists(select 1 from public.questions where content_key in ('r4-snail-tea','r4-hedgehog-umbrella','r4-frog-umbrella') and correct_slot<>3) then raise exception 'answer mapping changed'; end if;
 if (select options->3->>'label' from public.questions where content_key='r4-snail-tea' and content_version=1)<>'Улитка разлил чай' then raise exception 'v1 was mutated'; end if;
 if (select options->3->>'label' from public.questions where content_key='r4-snail-tea' and content_version=2)<>'Улитка разлила чай' then raise exception 'translation not corrected'; end if;
 if (select options->1->>'text' from public.questions where content_key='r4-hedgehog-umbrella' and content_version=2)<>'Вожык рамантуе парасон' then raise exception 'hedgehog distractor ambiguous'; end if;
 if (select options->2->>'text' from public.questions where content_key='r4-frog-umbrella' and content_version=2)<>'Жаба рамантуе парасон' then raise exception 'frog distractor ambiguous'; end if;
 if exists(select 1 from public.questions where content_key in ('r4-snail-tea','r4-hedgehog-umbrella','r4-frog-umbrella') and review_status<>'DRAFT') then raise exception 'false approval'; end if;
end $$;
delete from public.questions where content_key in ('r4-snail-tea','r4-hedgehog-umbrella','r4-frog-umbrella');
