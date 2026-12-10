-- A previously opened position-0 card must not lose answers or block the game.
begin;
update game_private.settings set allow_draft_content=true;
do $$
declare host uuid:=gen_random_uuid(); player uuid:=gen_random_uuid(); code text; gid uuid; legacy uuid; source_id uuid; snapshot jsonb;
begin
 insert into public.questions(language_pack,round,difficulty,prompt,options,correct_slot)
 select 'be-ru',r,case when n<=4 then 'EASY' when n<=14 then 'MEDIUM' else 'HARD' end,
 '{"text":"legacy fixture"}'::jsonb,'[{"text":"A"},{"text":"B"},{"text":"C"},{"text":"D"}]'::jsonb,0
 from generate_series(1,4) r,generate_series(1,22) n;
 perform set_config('request.jwt.claim.sub',host::text,true);
 snapshot:=public.create_room();code:=snapshot->>'code';gid:=(snapshot->>'gameId')::uuid;
 perform set_config('request.jwt.claim.sub',player::text,true);
 perform public.join_room(code,'Legacy player','fox');
 perform set_config('request.jwt.claim.sub',host::text,true);
 perform public.start_game(code);
 if (select count(*) from public.game_questions where game_id=gid)<>40 or exists(select 1 from public.game_questions where game_id=gid and position=0) then raise exception 'new game contains a warmup';end if;
 -- Reproduce an older installation's already-open warmup without modifying history.
 select id into source_id from public.questions q where round=1 and not exists(select 1 from public.game_questions gq where gq.game_id=gid and gq.question_id=q.id) limit 1;
 insert into public.game_questions(game_id,question_id,round,position,prompt,options,correct_slot)
 select gid,id,1,0,prompt,options,0 from public.questions where id=source_id returning id into legacy;
 perform game_private.open_question(gid,1,0);
 perform set_config('request.jwt.claim.sub',player::text,true);
 perform public.submit_answer(code,legacy,0);
 if (public.get_snapshot(code)->>'myScore')::int<>0 then raise exception 'legacy warmup was rescored';end if;
 perform set_config('request.jwt.claim.sub',host::text,true);
 perform public.advance_game(code,(public.get_snapshot(code)->>'version')::bigint);
 if (public.get_snapshot(code)->>'position')::int<>1 then raise exception 'legacy warmup cannot advance';end if;
 if not exists(select 1 from public.player_answers where game_question_id=legacy) or not exists(select 1 from public.game_questions where id=legacy and closed_at is not null) then raise exception 'legacy answers were lost';end if;
 -- An old pending round introduction skips position 0 as well.
 update public.games set current_round=2,current_position=0,status='ROUND_INTRO',version=version+1 where id=gid;
 perform public.advance_game(code,(public.get_snapshot(code)->>'version')::bigint);
 snapshot:=public.get_snapshot(code);
 if (snapshot->>'round')::int<>2 or (snapshot->>'position')::int<>1 then raise exception 'old intro still opens a warmup';end if;
 raise notice 'New 40-card games and legacy warmup continuity passed';
end $$;
rollback;
