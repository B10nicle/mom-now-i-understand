begin;
update game_private.settings set allow_draft_content=true;
do $$
declare host uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); other_device uuid:=gen_random_uuid(); request_id uuid:=gen_random_uuid(); code text; gid uuid; next_gid uuid; qid uuid; snap jsonb; rec jsonb; secret text; pid uuid; n int; pos int; correct int; steps int:=0; seen int:=0; round_results int:=0; before_history jsonb; failed boolean;
begin
 -- Enough distinct questions for two complete games, without warmups.
 for n in 1..4 loop
  for pos in 0..21 loop
   insert into public.questions(language_pack,round,difficulty,prompt,options,correct_slot) values('be-ru',n,case when pos<6 then 'EASY' when pos<16 then 'MEDIUM' else 'HARD' end,'{"text":"test"}', '[{"text":"a","label":"A"},{"text":"b","label":"B"},{"text":"c","label":"C"},{"text":"d","label":"D"}]',0);
  end loop;
 end loop;
 perform set_config('request.jwt.claim.sub',host::text,true);
 rec:=public.create_room('be-ru',request_id); code:=rec->>'code';gid:=(rec->>'gameId')::uuid;
 if public.create_room('be-ru',request_id)<>rec then raise exception 'room creation not idempotent'; end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 rec:=public.join_room(code,'A','fox'); pid:=(rec->>'playerId')::uuid; secret:=rec->>'recoveryCode';
 perform set_config('request.jwt.claim.sub',b::text,true); perform public.join_room(code,'B','bear');
 perform set_config('request.jwt.claim.sub',host::text,true);
 update game_private.settings set allow_draft_content=false;
 failed:=false;begin perform public.start_game(code);exception when others then failed:=true;end;
 if not failed or (select status from public.games where id=gid)<>'LOBBY' or exists(select 1 from public.game_questions where game_id=gid) then raise exception 'draft gate or transactional rollback failed';end if;
 update game_private.settings set allow_draft_content=true;
 perform public.start_game(code);
 loop
  snap:=public.get_snapshot(code);steps:=steps+1;
  if steps>120 then raise exception 'state machine did not finish'; end if;
  if snap->>'status'='QUESTION_ACTIVE' then
   seen:=seen+1;qid:=(snap->'question'->>'id')::uuid;
   select correct_slot into correct from public.game_questions where id=qid;
   if (snap->>'position')::int not between 1 and 10 then raise exception 'unexpected warmup';end if;
   if snap->'question' ? 'correctSlot' or snap->'question'->'options'->0 ? 'label' then raise exception 'premature answer reveal';end if;
   -- Soft deadline must not reduce score or close voting.
   update public.game_questions set deadline_at=clock_timestamp()-interval '1 minute' where id=qid;
   perform set_config('request.jwt.claim.sub',a::text,true);perform public.submit_answer(code,qid,correct);
   perform set_config('request.jwt.claim.sub',b::text,true);perform public.submit_answer(code,qid,correct);
   perform set_config('request.jwt.claim.sub',host::text,true);
   snap:=public.get_snapshot(code);
   if snap->>'status'<>'ANSWER_REVEAL' then raise exception 'last answer did not close';end if;
  elsif snap->>'status'='ROUND_RESULTS' then
   round_results:=round_results+1;
   if (snap->>'round')::int=4 then raise exception 'fourth round must lead directly to final results';end if;
   perform public.advance_game(code,(snap->>'version')::bigint);
  elsif snap->>'status'='FINAL_RESULTS' then
   if jsonb_array_length(public.get_game_history(code))<>1 then raise exception 'final rating was not saved automatically';end if;
   perform public.advance_game(code,(snap->>'version')::bigint);
  elsif snap->>'status'='FINISHED' then exit;
  else perform public.advance_game(code,(snap->>'version')::bigint);
  end if;
 end loop;
 if seen<>40 then raise exception 'expected 40 cards, got %',seen;end if;
 if round_results<>3 then raise exception 'expected only three intermediate ratings';end if;
 if exists(select 1 from jsonb_array_elements(snap->'leaderboard') e where (e->>'score')::int<>100 or (e->>'place')::int<>1 or e->'rounds'<>'[10,20,30,40]'::jsonb) then raise exception 'score/rank/maxima mismatch';end if;
 before_history:=public.get_game_history(code);
 if jsonb_array_length(before_history)<>1 then raise exception 'history missing';end if;
 next_gid:=public.rematch(code,gid);
 if public.rematch(code,gid)<>next_gid then raise exception 'rematch not idempotent';end if;
 if (select count(*) from public.players where room_id=(select room_id from public.games where id=gid))<>2 then raise exception 'rematch lost roster';end if;
 if public.get_game_history(code)<>before_history then raise exception 'history mutated';end if;
 perform public.start_game(code);
 if exists(select 1 from public.game_questions one join public.game_questions two using(question_id) where one.game_id=gid and two.game_id=next_gid) then raise exception 'rematch reused questions despite sufficient pool';end if;
 -- Recovery rotates secret, transfers same player, keeps historical score.
 perform set_config('request.jwt.claim.sub',other_device::text,true);
 rec:=public.recover_player(code,secret);
 if rec->>'playerId'<>pid::text or rec->>'recoveryCode'=secret then raise exception 'recovery did not rotate';end if;
 failed:=false;begin perform public.recover_player(code,secret);exception when others then failed:=true;end;
 if not failed then raise exception 'old recovery code accepted';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 failed:=false;begin perform public.get_snapshot(code);exception when others then failed:=true;end;
 if not failed then raise exception 'old device still authorized';end if;
 raise notice 'Full 40-card game, scoring, history, rematch and recovery tests passed';
end $$;
rollback;
