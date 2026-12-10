-- Approved 10 December 2026: 10 scored questions per round, no warmups.
-- Final reveal is preserved; the next host advance opens the final rating directly.
-- Historical questions, answers and scores are left intact. An already-open legacy
-- position-0 card can finish normally; future rounds start at position 1.
begin;
alter table public.games alter column current_position set default 1;

create or replace function game_private.prepare_game(p_game uuid,p_pack text)
returns void language plpgsql set search_path='' as $$
declare n int; pos int; picked public.questions; wanted text; opts jsonb; correct int;
begin
 for n in 1..4 loop
  for pos in 1..10 loop
   wanted:=case when pos<=2 then 'EASY' when pos<=7 then 'MEDIUM' else 'HARD' end;
   select q.* into picked from public.questions q
   where q.language_pack=p_pack and q.round=n and q.difficulty=wanted
    and (q.review_status='APPROVED' or (q.review_status='DRAFT' and (select allow_draft_content from game_private.settings where id)))
    and not exists(select 1 from public.questions newer where newer.language_pack=q.language_pack and newer.content_key=q.content_key and newer.content_version>q.content_version and (newer.review_status='APPROVED' or (newer.review_status='DRAFT' and (select allow_draft_content from game_private.settings where id))))
    and not exists(select 1 from public.game_questions gq where gq.game_id=p_game and gq.question_id=q.id)
   order by exists(select 1 from public.game_questions oldq join public.games oldg on oldg.id=oldq.game_id where oldg.room_id=(select room_id from public.games where id=p_game) and oldg.id<>p_game and oldq.question_id=q.id),random() limit 1;
   if not found then raise exception 'insufficient questions for round %, difficulty %',n,wanted; end if;
   select jsonb_agg(option order by shuffled),max(shuffled-1) filter(where original=picked.correct_slot+1)
    into opts,correct
   from (select option,original,row_number() over(order by random()) as shuffled from jsonb_array_elements(picked.options) with ordinality as x(option,original)) s;
   insert into public.game_questions(game_id,question_id,round,position,prompt,options,correct_slot) values(p_game,picked.id,n,pos,picked.prompt,opts,correct);
  end loop;
 end loop;
end $$;

create or replace function public.advance_game(p_code text,p_expected_version bigint)
returns void language plpgsql security definer set search_path='' as $$
declare r public.rooms; g public.games;
begin
 r:=game_private.lock_room(p_code,true);
 select * into g from public.games where id=r.current_game_id;
 if g.version is distinct from p_expected_version then raise exception 'stale state'; end if;
 case g.status
 when 'RULES' then update public.games set status='ROUND_INTRO',current_position=1,version=version+1 where id=g.id;
 when 'ROUND_INTRO' then perform game_private.open_question(g.id,g.current_round,1);
 when 'ANSWER_REVEAL' then
  if g.current_position<10 then perform game_private.open_question(g.id,g.current_round,g.current_position+1);
  elsif g.current_round=4 then update public.games set status='FINAL_RESULTS',finished_at=clock_timestamp(),version=version+1 where id=g.id;
  else update public.games set status='ROUND_RESULTS',version=version+1 where id=g.id; end if;
 when 'ROUND_RESULTS' then
  if g.current_round<4 then update public.games set current_round=current_round+1,current_position=1,status='ROUND_INTRO',version=version+1 where id=g.id;
  else update public.games set status='FINAL_RESULTS',finished_at=clock_timestamp(),version=version+1 where id=g.id; end if;
 when 'FINAL_RESULTS' then update public.games set status='FINISHED',finished_at=coalesce(finished_at,clock_timestamp()),version=version+1 where id=g.id;
 else raise exception 'cannot advance from %',g.status;
 end case;
end $$;

notify pgrst, 'reload schema';
commit;
