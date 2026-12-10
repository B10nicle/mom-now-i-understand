-- Server-authoritative game engine; apply after 001_initial.sql.
begin;
create extension if not exists pgcrypto with schema extensions;
alter table public.rooms add column language_pack text not null default 'be-ru';
alter table public.rooms add column current_game_id uuid;
alter table public.rooms add constraint rooms_current_game_fk foreign key(id,current_game_id) references public.games(room_id,id);
alter table public.games add column current_round smallint not null default 1 check(current_round between 1 and 4);
alter table public.games add column current_position smallint not null default 0 check(current_position between 0 and 10);
alter table public.games add column finished_at timestamptz;
alter table public.game_roster add column name_snapshot text;
alter table public.game_roster add column avatar_snapshot text;
create index player_answers_game_idx on public.player_answers(game_id,player_id);
create index questions_pack_round_idx on public.questions(language_pack,round,difficulty);

-- Internal helpers are inaccessible to browser roles.
create schema if not exists game_private;
revoke all on schema game_private from public, anon, authenticated;
create function game_private.lock_room(p_code text,p_host boolean default false)
returns public.rooms language plpgsql security definer set search_path='' as $$
declare r public.rooms;
begin
 if auth.uid() is null then raise exception 'authentication required'; end if;
 select * into r from public.rooms where code=upper(trim(p_code)) for update;
 if not found then raise exception 'room unavailable'; end if;
 if p_host and r.host_id<>auth.uid() then raise exception 'host required'; end if;
 return r;
end $$;
create function game_private.member(p_room uuid)
returns uuid language sql stable security definer set search_path='' as $$
 select id from public.players where room_id=p_room and auth_id=auth.uid()
$$;
create function game_private.touch(p_game uuid)
returns void language sql set search_path='' as $$
 update public.games set version=version+1 where id=p_game
$$;
create function game_private.new_game(p_room uuid)
returns uuid language plpgsql set search_path='' as $$
declare g uuid;
begin
 insert into public.games(room_id) values(p_room) returning id into g;
 update public.rooms set current_game_id=g where id=p_room;
 return g;
end $$;
create function public.create_room(p_language_pack text default 'be-ru')
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.rooms; g uuid; c text;
begin
 if auth.uid() is null then raise exception 'authentication required'; end if;
 if p_language_pack is distinct from 'be-ru' then raise exception 'unsupported language pack'; end if;
 for i in 1..10 loop
  c:=upper(substr(encode(extensions.gen_random_bytes(6),'hex'),1,8));
  insert into public.rooms(code,host_id,language_pack) values(c,auth.uid(),p_language_pack)
   on conflict(code) do nothing returning * into r;
  exit when r.id is not null;
 end loop;
 if r.id is null then raise exception 'room code unavailable'; end if;
 g:=game_private.new_game(r.id);
 return jsonb_build_object('code',r.code,'gameId',g);
end $$;
create function public.join_room(p_code text,p_name text,p_avatar text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.rooms; g public.games; p public.players; secret text;
begin
 r:=game_private.lock_room(p_code);
 select * into g from public.games where id=r.current_game_id;
 select * into p from public.players where room_id=r.id and auth_id=auth.uid();
 if p.id is not null then return jsonb_build_object('playerId',p.id,'existing',true); end if;
 if g.status<>'LOBBY' then raise exception 'game already started'; end if;
 if p_name is null or char_length(trim(p_name)) not between 1 and 40 or p_avatar is null or p_avatar not in ('hedgehog','fox','squirrel','frog','bear','rabbit','owl','duck','stork','bison') then raise exception 'invalid profile'; end if;
 if (select count(*) from public.players where room_id=r.id)>=100 then raise exception 'room full'; end if;
 secret:=encode(extensions.gen_random_bytes(24),'hex');
 insert into public.players(room_id,auth_id,name,avatar,recovery_hash)
 values(r.id,auth.uid(),trim(p_name),p_avatar,encode(extensions.digest(secret,'sha256'),'hex')) returning * into p;
 perform game_private.touch(g.id);
 return jsonb_build_object('playerId',p.id,'recoveryCode',secret,'existing',false);
end $$;
-- Recovery code is 192 random bits; rotate on use. Add deployment rate limits before release.
create function public.recover_player(p_code text,p_recovery_code text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.rooms; p public.players; secret text;
begin
 r:=game_private.lock_room(p_code);
 if p_recovery_code is null or p_recovery_code !~ '^[0-9a-f]{48}$' then raise exception 'invalid recovery code'; end if;
 select * into p from public.players where room_id=r.id and recovery_hash=encode(extensions.digest(p_recovery_code,'sha256'),'hex');
 if not found then raise exception 'invalid recovery code'; end if;
 if exists(select 1 from public.players where room_id=r.id and auth_id=auth.uid() and id<>p.id) then raise exception 'identity already registered'; end if;
 -- Host role is bound to the original auth identity, not to a player code.
 secret:=encode(extensions.gen_random_bytes(24),'hex');
 update public.players set auth_id=auth.uid(),recovery_hash=encode(extensions.digest(secret,'sha256'),'hex') where id=p.id;
 perform game_private.touch(r.current_game_id);
 return jsonb_build_object('playerId',p.id,'recoveryCode',secret);
end $$;

-- Catalog options use objects containing public text and/or image and optional reveal label.
-- Correct slot is stored separately. Snapshot strips any unapproved catalog fields.
create function game_private.public_option(p_option jsonb,p_reveal boolean)
returns jsonb language sql immutable set search_path='' as $$
 select jsonb_strip_nulls(jsonb_build_object('text',case when p_option ? 'image' then null else p_option->'text' end,'image',p_option->'image','label',case when p_reveal then p_option->'label' end))
$$;
create function game_private.prepare_game(p_game uuid,p_pack text)
returns void language plpgsql set search_path='' as $$
declare n int; pos int; picked public.questions; wanted text; opts jsonb; correct int;
begin
 for n in 1..4 loop
  for pos in 0..10 loop
   wanted:=case when pos<=2 then 'EASY' when pos<=7 then 'MEDIUM' else 'HARD' end;
   select q.* into picked from public.questions q
   where q.language_pack=p_pack and q.round=n and q.difficulty=wanted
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
create function public.start_game(p_code text)
returns void language plpgsql security definer set search_path='' as $$
declare r public.rooms; g public.games;
begin
 r:=game_private.lock_room(p_code,true);
 select * into g from public.games where id=r.current_game_id;
 if g.status<>'LOBBY' then raise exception 'not in lobby'; end if;
 if not exists(select 1 from public.players where room_id=r.id) then raise exception 'no players'; end if;
 perform game_private.prepare_game(g.id,r.language_pack);
 insert into public.game_roster(game_id,player_id,name_snapshot,avatar_snapshot) select g.id,id,name,avatar from public.players where room_id=r.id;
 update public.games set status='RULES',version=version+1 where id=g.id;
end $$;
create function game_private.open_question(p_game uuid,p_round int,p_position int)
returns void language plpgsql set search_path='' as $$
declare t timestamptz:=clock_timestamp();
begin
 update public.game_questions set opened_at=t,deadline_at=t+make_interval(secs=>case when p_round=4 then 45 else 30 end)
 where game_id=p_game and round=p_round and position=p_position and opened_at is null;
 if not found then raise exception 'question already opened or missing'; end if;
 update public.games set status='QUESTION_ACTIVE',current_round=p_round,current_position=p_position,version=version+1 where id=p_game;
end $$;
create function game_private.close_question(p_game uuid)
returns void language plpgsql set search_path='' as $$
begin
 update public.game_questions q set closed_at=clock_timestamp() from public.games g
 where g.id=p_game and g.status='QUESTION_ACTIVE' and q.game_id=g.id and q.round=g.current_round and q.position=g.current_position and q.closed_at is null;
 if found then update public.games set status='ANSWER_REVEAL',version=version+1 where id=p_game; end if;
end $$;
create function public.close_question(p_code text,p_question_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare r public.rooms;
begin
 r:=game_private.lock_room(p_code,true);
 if not exists(select 1 from public.game_questions q join public.games g on g.id=q.game_id where g.id=r.current_game_id and q.id=p_question_id and q.round=g.current_round and q.position=g.current_position) then raise exception 'stale question'; end if;
 perform game_private.close_question(r.current_game_id);
end $$;
create function public.advance_game(p_code text,p_expected_version bigint)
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
  else update public.games set status='FINAL_RESULTS',version=version+1 where id=g.id; end if;
 when 'FINAL_RESULTS' then update public.games set status='FINISHED',finished_at=clock_timestamp(),version=version+1 where id=g.id;
 else raise exception 'cannot advance from %',g.status;
 end case;
end $$;
create function public.submit_answer(p_code text,p_question_id uuid,p_slot int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.rooms; g public.games; q public.game_questions; p uuid; previous_slot int; votes int; total int;
begin
 r:=game_private.lock_room(p_code);
 p:=game_private.member(r.id);
 select * into g from public.games where id=r.current_game_id;
 if p is null or not exists(select 1 from public.game_roster where game_id=g.id and player_id=p) then raise exception 'player required'; end if;
 if p_slot is null or p_slot not between 0 and 3 then raise exception 'invalid answer'; end if;
 select * into q from public.game_questions where game_id=g.id and id=p_question_id and round=g.current_round and position=g.current_position;
 if not found then raise exception 'stale question'; end if;
 select slot into previous_slot from public.player_answers where game_question_id=q.id and player_id=p;
 if found then
  if previous_slot<>p_slot then raise exception 'answer already submitted'; end if;
  return jsonb_build_object('accepted',true,'duplicate',true);
 end if;
 if g.status<>'QUESTION_ACTIVE' or q.closed_at is not null or q.opened_at is null then raise exception 'voting closed'; end if;
 -- Intentionally no deadline check: soft timer.
 insert into public.player_answers(game_id,game_question_id,player_id,slot) values(g.id,q.id,p,p_slot);
 select count(*) into votes from public.player_answers where game_question_id=q.id;
 select count(*) into total from public.game_roster where game_id=g.id;
 if votes=total then perform game_private.close_question(g.id); else perform game_private.touch(g.id); end if;
 return jsonb_build_object('accepted',true,'duplicate',false);
end $$;
create function game_private.leaderboard(p_game uuid)
returns jsonb language sql stable set search_path='' as $$
 with scores as (
 select gr.player_id,gr.name_snapshot as name,gr.avatar_snapshot as avatar,
 coalesce(sum(s.score) filter(where s.round=1),0) as r1,coalesce(sum(s.score) filter(where s.round=2),0) as r2,
 coalesce(sum(s.score) filter(where s.round=3),0) as r3,coalesce(sum(s.score) filter(where s.round=4),0) as r4,
 coalesce(sum(s.score),0) as total
 from public.game_roster gr left join public.player_scores s on s.game_id=gr.game_id and s.player_id=gr.player_id
 where gr.game_id=p_game group by gr.player_id,gr.name_snapshot,gr.avatar_snapshot
 ), ranked as (select *,rank() over(order by total desc) as place from scores)
 select coalesce(jsonb_agg(jsonb_build_object('playerId',player_id,'name',name,'avatar',avatar,'rounds',jsonb_build_array(r1,r2,r3,r4),'score',total,'place',place) order by place,name,player_id),'[]'::jsonb) from ranked
$$;
create function public.get_snapshot(p_code text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r public.rooms; g public.games; q public.game_questions; p uuid; host boolean; reveal boolean; result jsonb; card jsonb; votes int; eligible int; chosen int; opts jsonb;
begin
 if auth.uid() is null then raise exception 'authentication required'; end if;
 select * into r from public.rooms where code=upper(trim(p_code));
 if not found then raise exception 'room unavailable'; end if;
 p:=game_private.member(r.id); host:=r.host_id=auth.uid();
 if not host and p is null then raise exception 'join required'; end if;
 select * into g from public.games where id=r.current_game_id;
 result:=jsonb_build_object('code',r.code,'gameId',g.id,'status',g.status,'version',g.version,'round',g.current_round,'position',g.current_position,'isHost',host,'playerId',p,'serverTime',clock_timestamp());
 if g.status='LOBBY' then
  return result||jsonb_build_object('players',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'avatar',avatar) order by name,id) from public.players where room_id=r.id),'[]'::jsonb));
 end if;
 if g.status in ('QUESTION_ACTIVE','ANSWER_REVEAL') then
  select * into q from public.game_questions where game_id=g.id and round=g.current_round and position=g.current_position;
  reveal:=g.status='ANSWER_REVEAL';
  select count(*) into votes from public.player_answers where game_question_id=q.id;
  select count(*) into eligible from public.game_roster where game_id=g.id;
  select slot into chosen from public.player_answers where game_question_id=q.id and player_id=p;
  card:=jsonb_build_object('id',q.id,'deadlineAt',q.deadline_at,'openedAt',q.opened_at,'answeredCount',votes,'eligibleCount',eligible,'myAnswer',chosen);
  -- Only host's shared-screen client needs prompt and options; remote gets color slots only.
  if host then
   select jsonb_agg(game_private.public_option(o,reveal) order by i) into opts from jsonb_array_elements(q.options) with ordinality as e(o,i);
   card:=card||jsonb_build_object('prompt',jsonb_strip_nulls(jsonb_build_object('text',q.prompt->'text','image',q.prompt->'image')),'options',opts);
  end if;
  if reveal then
   card:=card||jsonb_build_object('correctSlot',q.correct_slot);
   if host then
    card:=card||jsonb_build_object('percentages',(select jsonb_agg(case when votes=0 then 0 else round(100.0*(select count(*) from public.player_answers a where a.game_question_id=q.id and a.slot=s)/votes) end order by s) from generate_series(0,3) s));
   end if;
  end if;
  result:=result||jsonb_build_object('question',card);
 end if;
 if p is not null then
  result:=result||jsonb_build_object('myScore',coalesce((select sum(score) from public.player_scores where game_id=g.id and player_id=p),0));
 end if;
 if g.status in ('ROUND_RESULTS','FINAL_RESULTS','FINISHED') then
  if host then result:=result||jsonb_build_object('leaderboard',game_private.leaderboard(g.id));
  else result:=result||jsonb_build_object('myResult',(select e from jsonb_array_elements(game_private.leaderboard(g.id)) e where e->>'playerId'=p::text)); end if;
 end if;
 return result;
end $$;
create function public.rematch(p_code text)
returns uuid language plpgsql security definer set search_path='' as $$
declare r public.rooms; g public.games;
begin
 r:=game_private.lock_room(p_code,true);
 select * into g from public.games where id=r.current_game_id;
 if g.status not in ('FINAL_RESULTS','FINISHED') then raise exception 'game not finished'; end if;
 update public.games set status='FINISHED',finished_at=coalesce(finished_at,clock_timestamp()),version=version+1 where id=g.id;
 return game_private.new_game(r.id);
end $$;
create function public.get_game_history(p_code text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r public.rooms;
begin
 select * into r from public.rooms where code=upper(trim(p_code)) and host_id=auth.uid();
 if not found then raise exception 'host required'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('gameId',id,'finishedAt',finished_at,'leaderboard',game_private.leaderboard(id)) order by finished_at desc) from public.games where room_id=r.id and status='FINISHED'),'[]'::jsonb);
end $$;
-- Publish a safe change signal, never raw question or answer rows.
create table public.room_signals(room_id uuid primary key references public.rooms, revision bigint not null default 0);
alter table public.room_signals enable row level security;
revoke all on public.room_signals from anon,authenticated;
grant select on public.room_signals to authenticated;
create function public.can_read_room_signal(p_room uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.rooms where id=p_room and host_id=auth.uid()) or exists(select 1 from public.players where room_id=p_room and auth_id=auth.uid())
$$;
create policy room_signal_members on public.room_signals for select to authenticated using(public.can_read_room_signal(room_id));
create function game_private.signal_game()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.room_signals(room_id,revision) values(new.room_id,1) on conflict(room_id) do update set revision=public.room_signals.revision+1;
 return new;
end $$;
create trigger game_signal after insert or update on public.games for each row execute function game_private.signal_game();
insert into public.room_signals(room_id) select id from public.rooms on conflict do nothing;
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then execute 'alter publication supabase_realtime add table public.room_signals'; end if;
end $$;
-- Explicitly restrict RPCs. No browser grants on game_private functions or original tables.
revoke all on all functions in schema game_private from public,anon,authenticated;
do $$ declare f regprocedure; begin
 foreach f in array array['public.create_room(text)'::regprocedure,'public.join_room(text,text,text)'::regprocedure,'public.recover_player(text,text)'::regprocedure,'public.start_game(text)'::regprocedure,'public.close_question(text,uuid)'::regprocedure,'public.advance_game(text,bigint)'::regprocedure,'public.submit_answer(text,uuid,integer)'::regprocedure,'public.get_snapshot(text)'::regprocedure,'public.rematch(text)'::regprocedure,'public.get_game_history(text)'::regprocedure,'public.can_read_room_signal(uuid)'::regprocedure] loop
 execute format('revoke all on function %s from public,anon,authenticated',f);
 execute format('grant execute on function %s to authenticated',f);
 end loop;
end $$;
commit;
