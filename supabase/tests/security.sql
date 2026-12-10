begin;
-- Verify real role grants, not only function behavior as owner.
set local role authenticated;
do $$
declare t text; denied boolean;
begin
 foreach t in array array['rooms','players','games','questions','game_questions','player_answers','game_roster'] loop
  denied:=false;
  begin execute format('select * from public.%I limit 1',t);exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'private table readable: %',t;end if;
 end loop;
 denied:=false;begin perform game_private.member(gen_random_uuid());exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'private function executable';end if;
 denied:=false;begin perform public.snapshot_core('ABCDEF12');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'internal snapshot executable';end if;
end $$;
reset role;
do $$
declare host uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); member_id uuid:=gen_random_uuid(); room_code text; other_code text; rid uuid; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',host::text,true);room_code:=public.create_room()->>'code';
 select id into rid from public.rooms where rooms.code=room_code;
 perform set_config('request.jwt.claim.sub',outsider::text,true);other_code:=public.create_room()->>'code';
 denied:=false;begin perform public.get_snapshot(room_code);exception when others then denied:=true;end;
 if not denied then raise exception 'cross-room snapshot access';end if;
 denied:=false;begin perform public.start_game(room_code);exception when others then denied:=true;end;
 if not denied then raise exception 'outsider controls host';end if;
 if public.can_read_room_signal(rid) then raise exception 'cross-room signal access';end if;
 perform set_config('request.jwt.claim.sub',member_id::text,true);perform public.join_room(room_code,'member','owl');
 if not public.can_read_room_signal(rid) then raise exception 'member cannot read signal';end if;
 denied:=false;begin perform public.start_game(room_code);exception when others then denied:=true;end;
 if not denied then raise exception 'player controls host';end if;
 perform set_config('request.jwt.claim.sub','',true);
 denied:=false;begin perform public.get_snapshot(room_code);exception when others then denied:=true;end;
 if not denied then raise exception 'unauthenticated snapshot';end if;
end $$;
rollback;
