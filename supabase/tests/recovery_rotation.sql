begin;
do $$
declare owner_id uuid:=gen_random_uuid();host_id uuid:=gen_random_uuid();other_id uuid:=gen_random_uuid();
 room_code text;joined jsonb;rotated jsonb;player_id uuid;secret text:=repeat('a',48);denied boolean;
begin
 perform set_config('request.jwt.claim.sub',host_id::text,true);room_code:=public.create_room()->>'code';
 perform set_config('request.jwt.claim.sub',owner_id::text,true);joined:=public.join_room(room_code,'Owner','fox');player_id:=(joined->>'playerId')::uuid;
 rotated:=public.rotate_recovery_code(room_code,secret);
 if public.rotate_recovery_code(room_code,secret)<>rotated then raise exception 'rotation not idempotent';end if;
 if (select recovery_hash from public.players where id=player_id)<>encode(extensions.digest(secret,'sha256'),'hex') then raise exception 'new hash not stored';end if;
 perform set_config('request.jwt.claim.sub',other_id::text,true);
 denied:=false;begin perform public.rotate_recovery_code(room_code,repeat('b',48));exception when others then denied:=true;end;
 if not denied then raise exception 'outsider rotated owner code';end if;
 denied:=false;begin perform public.recover_player(room_code,joined->>'recoveryCode');exception when others then denied:=true;end;
 if not denied then raise exception 'old recovery code still works';end if;
 perform public.recover_player(room_code,secret);
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 denied:=false;begin perform public.rotate_recovery_code(room_code,repeat('c',48));exception when others then denied:=true;end;
 if not denied then raise exception 'previous identity rotated code after transfer';end if;
 perform set_config('request.jwt.claim.sub','',true);
 denied:=false;begin perform public.rotate_recovery_code(room_code,secret);exception when others then denied:=true;end;
 if not denied then raise exception 'anonymous rotation allowed';end if;
end $$;
set local role anon;
do $$ begin
 if has_function_privilege(current_user,'public.rotate_recovery_code(text,text)','EXECUTE') then raise exception 'anon has rotation grant';end if;
end $$;
rollback;
