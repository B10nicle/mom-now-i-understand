-- Run against an isolated Supabase database after migrations; all fixtures roll back.
begin;
update game_private.settings set allow_draft_content=true;
do $$
declare host uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); code text; gid uuid; qid uuid; snap jsonb; rec jsonb; pid uuid; n int; pos int; refused boolean; correct int;
begin
 for n in 1..4 loop
  for pos in 0..10 loop
   insert into public.questions(language_pack,round,difficulty,prompt,options,correct_slot) values('be-ru',n,case when pos<=2 then 'EASY' when pos<=7 then 'MEDIUM' else 'HARD' end,jsonb_build_object('text','test'), '[{"text":"a","label":"A"},{"text":"b","label":"B"},{"text":"c","label":"C"},{"text":"d","label":"D"}]',0);
  end loop;
 end loop;
 perform set_config('request.jwt.claim.sub',host::text,true);
 rec:=public.create_room();code:=rec->>'code';gid:=(rec->>'gameId')::uuid;
 perform set_config('request.jwt.claim.sub',a::text,true);
 rec:=public.join_room(code,'A','fox');pid:=(rec->>'playerId')::uuid;
 perform set_config('request.jwt.claim.sub',b::text,true);
 perform public.join_room(code,'B','bear');
 perform set_config('request.jwt.claim.sub',host::text,true);
 perform public.start_game(code);
 if (select count(*) from public.game_questions where game_id=gid)<>40 then raise exception 'expected 40 questions'; end if;
 snap:=public.get_snapshot(code);perform public.advance_game(code,(snap->>'version')::bigint);
 snap:=public.get_snapshot(code);perform public.advance_game(code,(snap->>'version')::bigint);
 snap:=public.get_snapshot(code);qid:=(snap->'question'->>'id')::uuid;
 select correct_slot into correct from public.game_questions where id=qid;
 if snap->'question' ? 'correctSlot' or snap->'question'->'options'->0 ? 'label' then raise exception 'answer leak'; end if;
 update public.game_questions set deadline_at=clock_timestamp()-interval '1 second' where id=qid;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.submit_answer(code,qid,correct);
 perform public.submit_answer(code,qid,correct);
 if (select count(*) from public.player_answers where game_question_id=qid)<>1 then raise exception 'duplicate answer'; end if;
 refused:=false;
 begin perform public.submit_answer(code,qid,(correct+1)%4); exception when others then refused:=true; end;
 if not refused then raise exception 'changed answer accepted'; end if;
 snap:=public.get_snapshot(code);
 if snap->'question' ? 'options' then raise exception 'remote receives options'; end if;
 perform set_config('request.jwt.claim.sub',c::text,true);
 refused:=false;
 begin perform public.join_room(code,'C','owl'); exception when others then refused:=true; end;
 if not refused then raise exception 'late join accepted'; end if;
 perform set_config('request.jwt.claim.sub',b::text,true);
 perform public.submit_answer(code,qid,correct);
 snap:=public.get_snapshot(code);
 if snap->>'status'<>'ANSWER_REVEAL' or (snap->>'myScore')::int<>1 or (snap->>'position')::int<>1 then raise exception 'first question must score without a warmup'; end if;
 perform set_config('request.jwt.claim.sub',host::text,true);
 snap:=public.get_snapshot(code);perform public.advance_game(code,(snap->>'version')::bigint);
 snap:=public.get_snapshot(code);qid:=(snap->'question'->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.submit_answer(code,qid,(select correct_slot from public.game_questions where id=qid));
 perform set_config('request.jwt.claim.sub',host::text,true);
 perform public.close_question(code,qid);perform public.close_question(code,qid);
 if (select score from public.player_scores where game_id=gid and player_id=pid and round=1)<>2 then raise exception 'incorrect scoring'; end if;
 raise notice 'Game engine smoke test passed';
end $$;
rollback;
