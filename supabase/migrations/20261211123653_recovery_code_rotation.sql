begin;
-- The owner supplies a fresh 192-bit code before sending the request. Repeating
-- that exact write after a lost response sets the same hash, not another secret.
create function public.rotate_recovery_code(p_code text,p_recovery_code text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.rooms; player_id uuid;
begin
 r:=game_private.lock_room(p_code);
 if p_recovery_code is null or p_recovery_code !~ '^[0-9a-f]{48}$' then raise exception 'invalid recovery code'; end if;
 update public.players set recovery_hash=encode(extensions.digest(p_recovery_code,'sha256'),'hex')
 where room_id=r.id and auth_id=auth.uid() returning id into player_id;
 if not found then raise exception 'join required'; end if;
 return jsonb_build_object('playerId',player_id);
end $$;
revoke all on function public.rotate_recovery_code(text,text) from public,anon,authenticated;
grant execute on function public.rotate_recovery_code(text,text) to authenticated;
commit;
