begin;
-- Reaching the final rating saves history immediately, even if the host disconnects.
create or replace function public.advance_game(p_code text,p_expected_version bigint)
returns void language plpgsql security definer set search_path='' as $$
declare r public.rooms; g public.games;
begin
 r:=game_private.lock_room(p_code,true);
 select * into g from public.games where id=r.current_game_id;
 if g.version is distinct from p_expected_version then raise exception 'stale state'; end if;
 case g.status
 when 'RULES' then update public.games set status='ROUND_INTRO',version=version+1 where id=g.id;
 when 'ROUND_INTRO' then perform game_private.open_question(g.id,g.current_round,0);
 when 'ANSWER_REVEAL' then
  if g.current_position<10 then perform game_private.open_question(g.id,g.current_round,g.current_position+1);
  else update public.games set status='ROUND_RESULTS',version=version+1 where id=g.id; end if;
 when 'ROUND_RESULTS' then
  if g.current_round<4 then update public.games set current_round=current_round+1,current_position=0,status='ROUND_INTRO',version=version+1 where id=g.id;
  else update public.games set status='FINAL_RESULTS',finished_at=clock_timestamp(),version=version+1 where id=g.id; end if;
 when 'FINAL_RESULTS' then update public.games set status='FINISHED',finished_at=coalesce(finished_at,clock_timestamp()),version=version+1 where id=g.id;
 else raise exception 'cannot advance from %',g.status;
 end case;
end $$;
update public.games set finished_at=clock_timestamp() where status='FINAL_RESULTS' and finished_at is null;
create or replace function public.get_game_history(p_code text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r public.rooms;
begin
 select * into r from public.rooms where code=upper(trim(p_code)) and host_id=auth.uid();
 if not found then raise exception 'host required'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('gameId',id,'finishedAt',finished_at,'leaderboard',game_private.leaderboard(id)) order by finished_at desc) from public.games where room_id=r.id and status in ('FINAL_RESULTS','FINISHED')),'[]'::jsonb);
end $$;
commit;
