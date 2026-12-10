-- TEST PROJECT ONLY. Creates game tables and enables explicitly labelled draft content.

-- Refuses existing installations; no DROP or replacement of user tables.

begin;

do $$ begin
    if to_regclass('public.rooms') is not null then raise exception 'Installation already exists. Apply pending migrations separately; do not overwrite existing data.'; end if;
    if to_regprocedure('auth.uid()') is null then raise exception 'This installer requires a Supabase project with Auth enabled.'; end if;
  end $$;

-- Initial schema only. No client access until audited RPC/projections are installed.
create table public.rooms(id uuid primary key default gen_random_uuid(), code text unique not null, host_id uuid not null, created_at timestamptz not null default now());
create table public.players(id uuid primary key default gen_random_uuid(), room_id uuid not null references public.rooms, auth_id uuid not null, name text not null check(char_length(name) between 1 and 40), avatar text not null, recovery_hash text not null, unique(room_id,auth_id), unique(room_id,id));
create table public.games(id uuid primary key default gen_random_uuid(), room_id uuid not null references public.rooms, status text not null default 'LOBBY' check(status in ('LOBBY','RULES','ROUND_INTRO','QUESTION_ACTIVE','ANSWER_REVEAL','ROUND_RESULTS','FINAL_RESULTS','FINISHED')), version bigint not null default 0, created_at timestamptz not null default now(), unique(room_id,id));
create table public.game_roster(game_id uuid not null references public.games, player_id uuid not null references public.players, primary key(game_id,player_id));
create table public.questions(id uuid primary key default gen_random_uuid(), language_pack text not null, round smallint not null check(round between 1 and 4), difficulty text not null check(difficulty in ('EASY','MEDIUM','HARD')), prompt jsonb not null, options jsonb not null check(jsonb_typeof(options)='array' and jsonb_array_length(options)=4), correct_slot smallint not null check(correct_slot between 0 and 3));
create table public.game_questions(id uuid primary key default gen_random_uuid(), game_id uuid not null references public.games, question_id uuid not null references public.questions, round smallint not null check(round between 1 and 4), position smallint not null check(position between 0 and 10), prompt jsonb not null, options jsonb not null check(jsonb_typeof(options)='array' and jsonb_array_length(options)=4), correct_slot smallint not null check(correct_slot between 0 and 3), opened_at timestamptz, deadline_at timestamptz, closed_at timestamptz, unique(game_id,round,position), unique(game_id,question_id), unique(game_id,id));
create table public.player_answers(game_id uuid not null, game_question_id uuid not null, player_id uuid not null, slot smallint not null check(slot between 0 and 3), answered_at timestamptz not null default now(), primary key(game_question_id,player_id), foreign key(game_id,game_question_id) references public.game_questions(game_id,id), foreign key(game_id,player_id) references public.game_roster(game_id,player_id));
-- Derive scoring once from closed immutable question snapshots; position 0 is warmup.
create view public.player_scores with (security_invoker=true) as select a.game_id,a.player_id,q.round,sum(case when q.position>0 and a.slot=q.correct_slot then q.round else 0 end)::int as score from public.player_answers a join public.game_questions q on q.id=a.game_question_id and q.game_id=a.game_id where q.closed_at is not null group by a.game_id,a.player_id,q.round;
do $$ declare t text; begin foreach t in array array['rooms','players','games','game_roster','questions','game_questions','player_answers'] loop execute format('alter table public.%I enable row level security',t); execute format('revoke all on public.%I from anon, authenticated',t); end loop; end $$;
revoke all on public.player_scores from anon, authenticated;


-- Server-authoritative game engine; apply after 001_initial.sql.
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


-- Approval is explicit and versioned. A local preview database can opt into drafts.
alter table public.questions add column content_key text;
alter table public.questions add column content_version int not null default 1 check(content_version>0);
alter table public.questions add column review_status text not null default 'DRAFT' check(review_status in ('DRAFT','APPROVED','REJECTED'));
alter table public.questions add column reviewed_by text;
alter table public.questions add column reviewed_at timestamptz;
alter table public.questions add column review_reference text;
alter table public.questions add constraint approved_requires_review check(review_status<>'APPROVED' or (nullif(trim(reviewed_by),'') is not null and reviewed_at is not null and nullif(trim(review_reference),'') is not null));
create unique index questions_content_version on public.questions(language_pack,content_key,content_version);
create table game_private.settings(id boolean primary key default true check(id), allow_draft_content boolean not null default false);
insert into game_private.settings(id) values(true);
revoke all on game_private.settings from public,anon,authenticated;

create or replace function game_private.prepare_game(p_game uuid,p_pack text)
returns void language plpgsql set search_path='' as $$
declare n int; pos int; picked public.questions; wanted text; opts jsonb; correct int;
begin
 for n in 1..4 loop
  for pos in 0..10 loop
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

-- Keep the existing safe projection and enrich it with membership/profile data.
alter function public.get_snapshot(text) rename to snapshot_core;
revoke all on function public.snapshot_core(text) from public,anon,authenticated;
create function public.get_snapshot(p_code text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; r public.rooms; p uuid;
begin
 result:=public.snapshot_core(p_code);
 select * into r from public.rooms where code=result->>'code';
 p:=game_private.member(r.id);
 result:=result||jsonb_build_object('roomId',r.id,'contentPreview',(select allow_draft_content from game_private.settings where id));
 if p is not null then
  result:=result||jsonb_build_object('myProfile',(select jsonb_build_object('id',id,'name',name,'avatar',avatar) from public.players where id=p),
   'myResult',(select e from jsonb_array_elements(game_private.leaderboard(r.current_game_id)) e where e->>'playerId'=p::text));
 end if;
 return result;
end $$;
revoke all on function public.get_snapshot(text) from public,anon;
grant execute on function public.get_snapshot(text) to authenticated;

-- Idempotency for room creation, including a lost response after commit.
create table game_private.room_requests(auth_id uuid not null, request_id uuid not null, room_id uuid not null references public.rooms, primary key(auth_id,request_id));
revoke all on game_private.room_requests from public,anon,authenticated;
create function public.create_room(p_language_pack text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; r public.rooms;
begin
 if auth.uid() is null or p_request_id is null then raise exception 'authentication and request id required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||p_request_id::text,0));
 select rooms.* into r from game_private.room_requests req join public.rooms on rooms.id=req.room_id where req.auth_id=auth.uid() and req.request_id=p_request_id;
 if found then return jsonb_build_object('code',r.code,'gameId',r.current_game_id); end if;
 result:=public.create_room(p_language_pack);
 select * into r from public.rooms where code=result->>'code';
 insert into game_private.room_requests values(auth.uid(),p_request_id,r.id);
 return result;
end $$;
revoke all on function public.create_room(text,uuid) from public,anon;
grant execute on function public.create_room(text,uuid) to authenticated;

-- A duplicate rematch request cannot create or finish an additional session.
create function public.rematch(p_code text,p_game_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare r public.rooms;
begin
 r:=game_private.lock_room(p_code,true);
 if p_game_id is null or not exists(select 1 from public.games where id=p_game_id and room_id=r.id) then raise exception 'stale game'; end if;
 if r.current_game_id<>p_game_id then
  if exists(select 1 from public.games where id=p_game_id and status='FINISHED') then return r.current_game_id; end if;
  raise exception 'stale game';
 end if;
 return public.rematch(p_code);
end $$;
revoke all on function public.rematch(text,uuid) from public,anon;
grant execute on function public.rematch(text,uuid) to authenticated;
-- Browser clients must use request-aware entrypoints. Wrappers call these as owner.
revoke execute on function public.create_room(text) from authenticated;
revoke execute on function public.rematch(text) from authenticated;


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


-- Approved 10 December 2026: 10 scored questions per round, no warmups.
-- Final reveal is preserved; the next host advance opens the final rating directly.
-- Historical questions, answers and scores are left intact. An already-open legacy
-- position-0 card can finish normally; future rounds start at position 1.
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


-- New revisions only: existing question rows, answers and snapshots remain unchanged.
-- Correct-answer metadata is copied on the server, not embedded in this migration.
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at)
select q.language_pack,q.content_key,2,q.round,q.difficulty,q.prompt,
  (select jsonb_agg(case
    when q.content_key='r4-snail-tea' and opt->>'label'='Улитка разлил чай'
      then jsonb_set(opt,'{label}',to_jsonb('Улитка разлила чай'::text))
    when q.content_key='r4-hedgehog-umbrella' and opt->>'text'='Вожык нясе парасон'
      then jsonb_set(jsonb_set(opt,'{text}',to_jsonb('Вожык рамантуе парасон'::text)),'{label}',to_jsonb('Ёжик ремонтирует зонт'::text))
    when q.content_key='r4-frog-umbrella' and opt->>'text'='Жаба нясе парасон'
      then jsonb_set(jsonb_set(opt,'{text}',to_jsonb('Жаба рамантуе парасон'::text)),'{label}',to_jsonb('Лягушка ремонтирует зонт'::text))
    else opt end order by ord)
   from jsonb_array_elements(q.options) with ordinality as x(opt,ord)),
  q.correct_slot,'DRAFT',null,null,null
from public.questions q
where q.language_pack='be-ru' and q.content_key in ('r4-snail-tea','r4-hedgehog-umbrella','r4-frog-umbrella') and q.content_version=1
on conflict(language_pack,content_key,content_version) do nothing;


-- Generated from versioned server-only content. Never copy into public/ or src/.
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-sun',1,1,'EASY','{"text":"Сонца"}','[{"text":"солнце","label":"Сонца — солнце"},{"text":"яблоко","label":"Яблык — яблоко"},{"text":"носки","label":"Шкарпэткі — носки"},{"text":"карандаш","label":"Аловак — карандаш"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-apple',1,1,'EASY','{"text":"Яблык"}','[{"text":"яблоко","label":"Яблык — яблоко"},{"text":"дом","label":"Дом — дом"},{"text":"зонт","label":"Парасон — зонт"},{"text":"тетрадь","label":"Сшытак — тетрадь"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-house',1,1,'EASY','{"text":"Дом"}','[{"text":"дом","label":"Дом — дом"},{"text":"тыква","label":"Гарбуз — тыква"},{"text":"полотенце","label":"Ручнік — полотенце"},{"text":"пуговица","label":"Гузік — пуговица"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-pumpkin',1,1,'EASY','{"text":"Гарбуз"}','[{"text":"тыква","label":"Гарбуз — тыква"},{"text":"арбуз","label":"Кавун — арбуз"},{"text":"ковёр","label":"Дыван — ковёр"},{"text":"шляпа","label":"Капялюш — шляпа"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-watermelon',1,1,'EASY','{"text":"Кавун"}','[{"text":"арбуз","label":"Кавун — арбуз"},{"text":"свёкла","label":"Бурак — свёкла"},{"text":"диван","label":"Канапа — диван"},{"text":"платье","label":"Сукенка — платье"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-beet',1,1,'EASY','{"text":"Бурак"}','[{"text":"свёкла","label":"Бурак — свёкла"},{"text":"дыня","label":"Дыня — дыня"},{"text":"чай","label":"Гарбата — чай"},{"text":"юбка","label":"Спадніца — юбка"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-melon',1,1,'MEDIUM','{"text":"Дыня"}','[{"text":"дыня","label":"Дыня — дыня"},{"text":"носки","label":"Шкарпэткі — носки"},{"text":"карандаш","label":"Аловак — карандаш"},{"text":"рубашка","label":"Кашуля — рубашка"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-socks',1,1,'MEDIUM','{"text":"Шкарпэткі"}','[{"text":"носки","label":"Шкарпэткі — носки"},{"text":"зонт","label":"Парасон — зонт"},{"text":"тетрадь","label":"Сшытак — тетрадь"},{"text":"вилка","label":"Відэлец — вилка"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-umbrella',1,1,'MEDIUM','{"text":"Парасон"}','[{"text":"зонт","label":"Парасон — зонт"},{"text":"полотенце","label":"Ручнік — полотенце"},{"text":"пуговица","label":"Гузік — пуговица"},{"text":"тарелка","label":"Талерка — тарелка"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-towel',1,1,'MEDIUM','{"text":"Ручнік"}','[{"text":"полотенце","label":"Ручнік — полотенце"},{"text":"ковёр","label":"Дыван — ковёр"},{"text":"шляпа","label":"Капялюш — шляпа"},{"text":"поезд","label":"Цягнік — поезд"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-rug',1,1,'MEDIUM','{"text":"Дыван"}','[{"text":"ковёр","label":"Дыван — ковёр"},{"text":"диван","label":"Канапа — диван"},{"text":"платье","label":"Сукенка — платье"},{"text":"велосипед","label":"Ровар — велосипед"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-sofa',1,1,'MEDIUM','{"text":"Канапа"}','[{"text":"диван","label":"Канапа — диван"},{"text":"чай","label":"Гарбата — чай"},{"text":"юбка","label":"Спадніца — юбка"},{"text":"зеркало","label":"Люстэрка — зеркало"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-tea',1,1,'MEDIUM','{"text":"Гарбата"}','[{"text":"чай","label":"Гарбата — чай"},{"text":"карандаш","label":"Аловак — карандаш"},{"text":"рубашка","label":"Кашуля — рубашка"},{"text":"клубника","label":"Трускаўка — клубника"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-pencil',1,1,'MEDIUM','{"text":"Аловак"}','[{"text":"карандаш","label":"Аловак — карандаш"},{"text":"тетрадь","label":"Сшытак — тетрадь"},{"text":"вилка","label":"Відэлец — вилка"},{"text":"лук","label":"Цыбуля — лук"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-notebook',1,1,'MEDIUM','{"text":"Сшытак"}','[{"text":"тетрадь","label":"Сшытак — тетрадь"},{"text":"пуговица","label":"Гузік — пуговица"},{"text":"тарелка","label":"Талерка — тарелка"},{"text":"книга","label":"Кніга — книга"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-button',1,1,'MEDIUM','{"text":"Гузік"}','[{"text":"пуговица","label":"Гузік — пуговица"},{"text":"шляпа","label":"Капялюш — шляпа"},{"text":"поезд","label":"Цягнік — поезд"},{"text":"ключ","label":"Ключ — ключ"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-hat',1,1,'HARD','{"text":"Капялюш"}','[{"text":"шляпа","label":"Капялюш — шляпа"},{"text":"платье","label":"Сукенка — платье"},{"text":"велосипед","label":"Ровар — велосипед"},{"text":"гриб","label":"Грыб — гриб"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-dress',1,1,'HARD','{"text":"Сукенка"}','[{"text":"платье","label":"Сукенка — платье"},{"text":"юбка","label":"Спадніца — юбка"},{"text":"зеркало","label":"Люстэрка — зеркало"},{"text":"стул","label":"Крэсла — стул"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-skirt',1,1,'HARD','{"text":"Спадніца"}','[{"text":"юбка","label":"Спадніца — юбка"},{"text":"рубашка","label":"Кашуля — рубашка"},{"text":"клубника","label":"Трускаўка — клубника"},{"text":"часы","label":"Гадзіннік — часы"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-shirt',1,1,'HARD','{"text":"Кашуля"}','[{"text":"рубашка","label":"Кашуля — рубашка"},{"text":"вилка","label":"Відэлец — вилка"},{"text":"лук","label":"Цыбуля — лук"},{"text":"воздушный шар","label":"Паветраны шар — воздушный шар"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-fork',1,1,'HARD','{"text":"Відэлец"}','[{"text":"вилка","label":"Відэлец — вилка"},{"text":"тарелка","label":"Талерка — тарелка"},{"text":"книга","label":"Кніга — книга"},{"text":"лист дерева","label":"Ліст дрэва — лист дерева"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-plate',1,1,'HARD','{"text":"Талерка"}','[{"text":"тарелка","label":"Талерка — тарелка"},{"text":"поезд","label":"Цягнік — поезд"},{"text":"ключ","label":"Ключ — ключ"},{"text":"подарок","label":"Падарунак — подарок"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-train',1,1,'EASY','{"text":"Цягнік"}','[{"text":"поезд","label":"Цягнік — поезд"},{"text":"велосипед","label":"Ровар — велосипед"},{"text":"гриб","label":"Грыб — гриб"},{"text":"гвоздь","label":"Цвік — гвоздь"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-bike',1,1,'EASY','{"text":"Ровар"}','[{"text":"велосипед","label":"Ровар — велосипед"},{"text":"зеркало","label":"Люстэрка — зеркало"},{"text":"стул","label":"Крэсла — стул"},{"text":"ложка","label":"Лыжка — ложка"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-mirror',1,1,'EASY','{"text":"Люстэрка"}','[{"text":"зеркало","label":"Люстэрка — зеркало"},{"text":"клубника","label":"Трускаўка — клубника"},{"text":"часы","label":"Гадзіннік — часы"},{"text":"ножницы","label":"Нажніцы — ножницы"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-strawberry',1,1,'EASY','{"text":"Трускаўка"}','[{"text":"клубника","label":"Трускаўка — клубника"},{"text":"лук","label":"Цыбуля — лук"},{"text":"воздушный шар","label":"Паветраны шар — воздушный шар"},{"text":"расчёска","label":"Грабянец — расчёска"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-onion',1,1,'EASY','{"text":"Цыбуля"}','[{"text":"лук","label":"Цыбуля — лук"},{"text":"книга","label":"Кніга — книга"},{"text":"лист дерева","label":"Ліст дрэва — лист дерева"},{"text":"морковь","label":"Морква — морковь"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-book',1,1,'EASY','{"text":"Кніга"}','[{"text":"книга","label":"Кніга — книга"},{"text":"ключ","label":"Ключ — ключ"},{"text":"подарок","label":"Падарунак — подарок"},{"text":"груша","label":"Груша — груша"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-key',1,1,'MEDIUM','{"text":"Ключ"}','[{"text":"ключ","label":"Ключ — ключ"},{"text":"гриб","label":"Грыб — гриб"},{"text":"гвоздь","label":"Цвік — гвоздь"},{"text":"огурец","label":"Агурок — огурец"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-mushroom',1,1,'MEDIUM','{"text":"Грыб"}','[{"text":"гриб","label":"Грыб — гриб"},{"text":"стул","label":"Крэсла — стул"},{"text":"ложка","label":"Лыжка — ложка"},{"text":"картофелина","label":"Бульбіна — картофелина"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-chair',1,1,'MEDIUM','{"text":"Крэсла"}','[{"text":"стул","label":"Крэсла — стул"},{"text":"часы","label":"Гадзіннік — часы"},{"text":"ножницы","label":"Нажніцы — ножницы"},{"text":"снежинка","label":"Сняжынка — снежинка"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-clock',1,1,'MEDIUM','{"text":"Гадзіннік"}','[{"text":"часы","label":"Гадзіннік — часы"},{"text":"воздушный шар","label":"Паветраны шар — воздушный шар"},{"text":"расчёска","label":"Грабянец — расчёска"},{"text":"солнце","label":"Сонца — солнце"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-balloon',1,1,'MEDIUM','{"text":"Паветраны шар"}','[{"text":"воздушный шар","label":"Паветраны шар — воздушный шар"},{"text":"лист дерева","label":"Ліст дрэва — лист дерева"},{"text":"морковь","label":"Морква — морковь"},{"text":"яблоко","label":"Яблык — яблоко"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-leaf',1,1,'MEDIUM','{"text":"Ліст дрэва"}','[{"text":"лист дерева","label":"Ліст дрэва — лист дерева"},{"text":"подарок","label":"Падарунак — подарок"},{"text":"груша","label":"Груша — груша"},{"text":"дом","label":"Дом — дом"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-gift',1,1,'MEDIUM','{"text":"Падарунак"}','[{"text":"подарок","label":"Падарунак — подарок"},{"text":"гвоздь","label":"Цвік — гвоздь"},{"text":"огурец","label":"Агурок — огурец"},{"text":"тыква","label":"Гарбуз — тыква"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-nail',1,1,'MEDIUM','{"text":"Цвік"}','[{"text":"гвоздь","label":"Цвік — гвоздь"},{"text":"ложка","label":"Лыжка — ложка"},{"text":"картофелина","label":"Бульбіна — картофелина"},{"text":"арбуз","label":"Кавун — арбуз"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-spoon',1,1,'MEDIUM','{"text":"Лыжка"}','[{"text":"ложка","label":"Лыжка — ложка"},{"text":"ножницы","label":"Нажніцы — ножницы"},{"text":"снежинка","label":"Сняжынка — снежинка"},{"text":"свёкла","label":"Бурак — свёкла"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-scissors',1,1,'MEDIUM','{"text":"Нажніцы"}','[{"text":"ножницы","label":"Нажніцы — ножницы"},{"text":"расчёска","label":"Грабянец — расчёска"},{"text":"солнце","label":"Сонца — солнце"},{"text":"дыня","label":"Дыня — дыня"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-comb',1,1,'HARD','{"text":"Грабянец"}','[{"text":"расчёска","label":"Грабянец — расчёска"},{"text":"морковь","label":"Морква — морковь"},{"text":"яблоко","label":"Яблык — яблоко"},{"text":"носки","label":"Шкарпэткі — носки"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-carrot',1,1,'HARD','{"text":"Морква"}','[{"text":"морковь","label":"Морква — морковь"},{"text":"груша","label":"Груша — груша"},{"text":"дом","label":"Дом — дом"},{"text":"зонт","label":"Парасон — зонт"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-pear',1,1,'HARD','{"text":"Груша"}','[{"text":"груша","label":"Груша — груша"},{"text":"огурец","label":"Агурок — огурец"},{"text":"тыква","label":"Гарбуз — тыква"},{"text":"полотенце","label":"Ручнік — полотенце"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-cucumber',1,1,'HARD','{"text":"Агурок"}','[{"text":"огурец","label":"Агурок — огурец"},{"text":"картофелина","label":"Бульбіна — картофелина"},{"text":"арбуз","label":"Кавун — арбуз"},{"text":"ковёр","label":"Дыван — ковёр"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-potato',1,1,'HARD','{"text":"Бульбіна"}','[{"text":"картофелина","label":"Бульбіна — картофелина"},{"text":"снежинка","label":"Сняжынка — снежинка"},{"text":"свёкла","label":"Бурак — свёкла"},{"text":"диван","label":"Канапа — диван"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r1-snowflake',1,1,'HARD','{"text":"Сняжынка"}','[{"text":"снежинка","label":"Сняжынка — снежинка"},{"text":"солнце","label":"Сонца — солнце"},{"text":"дыня","label":"Дыня — дыня"},{"text":"чай","label":"Гарбата — чай"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-sun',1,2,'EASY','{"text":"Сонца"}','[{"image":"asset-27756f050e14a1cb","label":"Сонца — солнце"},{"image":"asset-3a7bd3e2360a3d29","label":"Яблык — яблоко"},{"image":"asset-54f6d9fbe8ee576f","label":"Шкарпэткі — носки"},{"image":"asset-13809668fb436386","label":"Аловак — карандаш"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-apple',1,2,'EASY','{"text":"Яблык"}','[{"image":"asset-3a7bd3e2360a3d29","label":"Яблык — яблоко"},{"image":"asset-d6e21286621a8586","label":"Дом — дом"},{"image":"asset-2974744982f08b20","label":"Парасон — зонт"},{"image":"asset-b53bcf919f24746d","label":"Сшытак — тетрадь"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-house',1,2,'EASY','{"text":"Дом"}','[{"image":"asset-d6e21286621a8586","label":"Дом — дом"},{"image":"asset-ff48e511e1638fc3","label":"Гарбуз — тыква"},{"image":"asset-10ca50a8a7148afd","label":"Ручнік — полотенце"},{"image":"asset-c3e2d78f3ff33572","label":"Гузік — пуговица"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-pumpkin',1,2,'EASY','{"text":"Гарбуз"}','[{"image":"asset-ff48e511e1638fc3","label":"Гарбуз — тыква"},{"image":"asset-31a2d5282683edb3","label":"Кавун — арбуз"},{"image":"asset-9fdaa7ee3f13a29e","label":"Дыван — ковёр"},{"image":"asset-18e1dd392168f601","label":"Капялюш — шляпа"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-watermelon',1,2,'EASY','{"text":"Кавун"}','[{"image":"asset-31a2d5282683edb3","label":"Кавун — арбуз"},{"image":"asset-8ff449dcfa6e7bb6","label":"Бурак — свёкла"},{"image":"asset-d32ce7bf0277fd2c","label":"Канапа — диван"},{"image":"asset-5b612edb571c479d","label":"Сукенка — платье"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-beet',1,2,'EASY','{"text":"Бурак"}','[{"image":"asset-8ff449dcfa6e7bb6","label":"Бурак — свёкла"},{"image":"asset-a73860a05ec07cb9","label":"Дыня — дыня"},{"image":"asset-a9f74d1ec36ebdeb","label":"Гарбата — чай"},{"image":"asset-3abafce5bc548613","label":"Спадніца — юбка"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-melon',1,2,'MEDIUM','{"text":"Дыня"}','[{"image":"asset-a73860a05ec07cb9","label":"Дыня — дыня"},{"image":"asset-54f6d9fbe8ee576f","label":"Шкарпэткі — носки"},{"image":"asset-13809668fb436386","label":"Аловак — карандаш"},{"image":"asset-a52514252adf8606","label":"Кашуля — рубашка"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-socks',1,2,'MEDIUM','{"text":"Шкарпэткі"}','[{"image":"asset-54f6d9fbe8ee576f","label":"Шкарпэткі — носки"},{"image":"asset-2974744982f08b20","label":"Парасон — зонт"},{"image":"asset-b53bcf919f24746d","label":"Сшытак — тетрадь"},{"image":"asset-8d0c7ac992af2f49","label":"Відэлец — вилка"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-umbrella',1,2,'MEDIUM','{"text":"Парасон"}','[{"image":"asset-2974744982f08b20","label":"Парасон — зонт"},{"image":"asset-10ca50a8a7148afd","label":"Ручнік — полотенце"},{"image":"asset-c3e2d78f3ff33572","label":"Гузік — пуговица"},{"image":"asset-3b56c3520006aaeb","label":"Талерка — тарелка"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-towel',1,2,'MEDIUM','{"text":"Ручнік"}','[{"image":"asset-10ca50a8a7148afd","label":"Ручнік — полотенце"},{"image":"asset-9fdaa7ee3f13a29e","label":"Дыван — ковёр"},{"image":"asset-18e1dd392168f601","label":"Капялюш — шляпа"},{"image":"asset-116f54c41d0405db","label":"Цягнік — поезд"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-rug',1,2,'MEDIUM','{"text":"Дыван"}','[{"image":"asset-9fdaa7ee3f13a29e","label":"Дыван — ковёр"},{"image":"asset-d32ce7bf0277fd2c","label":"Канапа — диван"},{"image":"asset-5b612edb571c479d","label":"Сукенка — платье"},{"image":"asset-163c18e0068f0a59","label":"Ровар — велосипед"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-sofa',1,2,'MEDIUM','{"text":"Канапа"}','[{"image":"asset-d32ce7bf0277fd2c","label":"Канапа — диван"},{"image":"asset-a9f74d1ec36ebdeb","label":"Гарбата — чай"},{"image":"asset-3abafce5bc548613","label":"Спадніца — юбка"},{"image":"asset-00154761637ca746","label":"Люстэрка — зеркало"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-tea',1,2,'MEDIUM','{"text":"Гарбата"}','[{"image":"asset-a9f74d1ec36ebdeb","label":"Гарбата — чай"},{"image":"asset-13809668fb436386","label":"Аловак — карандаш"},{"image":"asset-a52514252adf8606","label":"Кашуля — рубашка"},{"image":"asset-5e737f891db11754","label":"Трускаўка — клубника"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-pencil',1,2,'MEDIUM','{"text":"Аловак"}','[{"image":"asset-13809668fb436386","label":"Аловак — карандаш"},{"image":"asset-b53bcf919f24746d","label":"Сшытак — тетрадь"},{"image":"asset-8d0c7ac992af2f49","label":"Відэлец — вилка"},{"image":"asset-288971671685b8da","label":"Цыбуля — лук"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-notebook',1,2,'MEDIUM','{"text":"Сшытак"}','[{"image":"asset-b53bcf919f24746d","label":"Сшытак — тетрадь"},{"image":"asset-c3e2d78f3ff33572","label":"Гузік — пуговица"},{"image":"asset-3b56c3520006aaeb","label":"Талерка — тарелка"},{"image":"asset-92719fe0cf8cd515","label":"Кніга — книга"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-button',1,2,'MEDIUM','{"text":"Гузік"}','[{"image":"asset-c3e2d78f3ff33572","label":"Гузік — пуговица"},{"image":"asset-18e1dd392168f601","label":"Капялюш — шляпа"},{"image":"asset-116f54c41d0405db","label":"Цягнік — поезд"},{"image":"asset-2c70e12b7a0646f9","label":"Ключ — ключ"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-hat',1,2,'HARD','{"text":"Капялюш"}','[{"image":"asset-18e1dd392168f601","label":"Капялюш — шляпа"},{"image":"asset-5b612edb571c479d","label":"Сукенка — платье"},{"image":"asset-163c18e0068f0a59","label":"Ровар — велосипед"},{"image":"asset-5ef2c394d5b63e41","label":"Грыб — гриб"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-dress',1,2,'HARD','{"text":"Сукенка"}','[{"image":"asset-5b612edb571c479d","label":"Сукенка — платье"},{"image":"asset-3abafce5bc548613","label":"Спадніца — юбка"},{"image":"asset-00154761637ca746","label":"Люстэрка — зеркало"},{"image":"asset-3d7eb3d3dab17ee5","label":"Крэсла — стул"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-skirt',1,2,'HARD','{"text":"Спадніца"}','[{"image":"asset-3abafce5bc548613","label":"Спадніца — юбка"},{"image":"asset-a52514252adf8606","label":"Кашуля — рубашка"},{"image":"asset-5e737f891db11754","label":"Трускаўка — клубника"},{"image":"asset-d8198efa3604d164","label":"Гадзіннік — часы"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-shirt',1,2,'HARD','{"text":"Кашуля"}','[{"image":"asset-a52514252adf8606","label":"Кашуля — рубашка"},{"image":"asset-8d0c7ac992af2f49","label":"Відэлец — вилка"},{"image":"asset-288971671685b8da","label":"Цыбуля — лук"},{"image":"asset-00477ad8a4431d45","label":"Паветраны шар — воздушный шар"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-fork',1,2,'HARD','{"text":"Відэлец"}','[{"image":"asset-8d0c7ac992af2f49","label":"Відэлец — вилка"},{"image":"asset-3b56c3520006aaeb","label":"Талерка — тарелка"},{"image":"asset-92719fe0cf8cd515","label":"Кніга — книга"},{"image":"asset-9f91161f43433e49","label":"Ліст дрэва — лист дерева"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-plate',1,2,'HARD','{"text":"Талерка"}','[{"image":"asset-3b56c3520006aaeb","label":"Талерка — тарелка"},{"image":"asset-116f54c41d0405db","label":"Цягнік — поезд"},{"image":"asset-2c70e12b7a0646f9","label":"Ключ — ключ"},{"image":"asset-a1954b15a7459a2f","label":"Падарунак — подарок"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-train',1,2,'EASY','{"text":"Цягнік"}','[{"image":"asset-116f54c41d0405db","label":"Цягнік — поезд"},{"image":"asset-163c18e0068f0a59","label":"Ровар — велосипед"},{"image":"asset-5ef2c394d5b63e41","label":"Грыб — гриб"},{"image":"asset-0ac41a0ec75bfa52","label":"Цвік — гвоздь"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-bike',1,2,'EASY','{"text":"Ровар"}','[{"image":"asset-163c18e0068f0a59","label":"Ровар — велосипед"},{"image":"asset-00154761637ca746","label":"Люстэрка — зеркало"},{"image":"asset-3d7eb3d3dab17ee5","label":"Крэсла — стул"},{"image":"asset-7f480e744a79953e","label":"Лыжка — ложка"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-mirror',1,2,'EASY','{"text":"Люстэрка"}','[{"image":"asset-00154761637ca746","label":"Люстэрка — зеркало"},{"image":"asset-5e737f891db11754","label":"Трускаўка — клубника"},{"image":"asset-d8198efa3604d164","label":"Гадзіннік — часы"},{"image":"asset-493a15e7bda88b07","label":"Нажніцы — ножницы"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-strawberry',1,2,'EASY','{"text":"Трускаўка"}','[{"image":"asset-5e737f891db11754","label":"Трускаўка — клубника"},{"image":"asset-288971671685b8da","label":"Цыбуля — лук"},{"image":"asset-00477ad8a4431d45","label":"Паветраны шар — воздушный шар"},{"image":"asset-ef4e3f5079838746","label":"Грабянец — расчёска"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-onion',1,2,'EASY','{"text":"Цыбуля"}','[{"image":"asset-288971671685b8da","label":"Цыбуля — лук"},{"image":"asset-92719fe0cf8cd515","label":"Кніга — книга"},{"image":"asset-9f91161f43433e49","label":"Ліст дрэва — лист дерева"},{"image":"asset-b96482290a873ee9","label":"Морква — морковь"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-book',1,2,'EASY','{"text":"Кніга"}','[{"image":"asset-92719fe0cf8cd515","label":"Кніга — книга"},{"image":"asset-2c70e12b7a0646f9","label":"Ключ — ключ"},{"image":"asset-a1954b15a7459a2f","label":"Падарунак — подарок"},{"image":"asset-97cfbe87531abe0c","label":"Груша — груша"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-key',1,2,'MEDIUM','{"text":"Ключ"}','[{"image":"asset-2c70e12b7a0646f9","label":"Ключ — ключ"},{"image":"asset-5ef2c394d5b63e41","label":"Грыб — гриб"},{"image":"asset-0ac41a0ec75bfa52","label":"Цвік — гвоздь"},{"image":"asset-dd832404e8eeb907","label":"Агурок — огурец"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-mushroom',1,2,'MEDIUM','{"text":"Грыб"}','[{"image":"asset-5ef2c394d5b63e41","label":"Грыб — гриб"},{"image":"asset-3d7eb3d3dab17ee5","label":"Крэсла — стул"},{"image":"asset-7f480e744a79953e","label":"Лыжка — ложка"},{"image":"asset-e91c254ad58860a0","label":"Бульбіна — картофелина"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-chair',1,2,'MEDIUM','{"text":"Крэсла"}','[{"image":"asset-3d7eb3d3dab17ee5","label":"Крэсла — стул"},{"image":"asset-d8198efa3604d164","label":"Гадзіннік — часы"},{"image":"asset-493a15e7bda88b07","label":"Нажніцы — ножницы"},{"image":"asset-de5a1adf4fedcce1","label":"Сняжынка — снежинка"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-clock',1,2,'MEDIUM','{"text":"Гадзіннік"}','[{"image":"asset-d8198efa3604d164","label":"Гадзіннік — часы"},{"image":"asset-00477ad8a4431d45","label":"Паветраны шар — воздушный шар"},{"image":"asset-ef4e3f5079838746","label":"Грабянец — расчёска"},{"image":"asset-27756f050e14a1cb","label":"Сонца — солнце"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-balloon',1,2,'MEDIUM','{"text":"Паветраны шар"}','[{"image":"asset-00477ad8a4431d45","label":"Паветраны шар — воздушный шар"},{"image":"asset-9f91161f43433e49","label":"Ліст дрэва — лист дерева"},{"image":"asset-b96482290a873ee9","label":"Морква — морковь"},{"image":"asset-3a7bd3e2360a3d29","label":"Яблык — яблоко"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-leaf',1,2,'MEDIUM','{"text":"Ліст дрэва"}','[{"image":"asset-9f91161f43433e49","label":"Ліст дрэва — лист дерева"},{"image":"asset-a1954b15a7459a2f","label":"Падарунак — подарок"},{"image":"asset-97cfbe87531abe0c","label":"Груша — груша"},{"image":"asset-d6e21286621a8586","label":"Дом — дом"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-gift',1,2,'MEDIUM','{"text":"Падарунак"}','[{"image":"asset-a1954b15a7459a2f","label":"Падарунак — подарок"},{"image":"asset-0ac41a0ec75bfa52","label":"Цвік — гвоздь"},{"image":"asset-dd832404e8eeb907","label":"Агурок — огурец"},{"image":"asset-ff48e511e1638fc3","label":"Гарбуз — тыква"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-nail',1,2,'MEDIUM','{"text":"Цвік"}','[{"image":"asset-0ac41a0ec75bfa52","label":"Цвік — гвоздь"},{"image":"asset-7f480e744a79953e","label":"Лыжка — ложка"},{"image":"asset-e91c254ad58860a0","label":"Бульбіна — картофелина"},{"image":"asset-31a2d5282683edb3","label":"Кавун — арбуз"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-spoon',1,2,'MEDIUM','{"text":"Лыжка"}','[{"image":"asset-7f480e744a79953e","label":"Лыжка — ложка"},{"image":"asset-493a15e7bda88b07","label":"Нажніцы — ножницы"},{"image":"asset-de5a1adf4fedcce1","label":"Сняжынка — снежинка"},{"image":"asset-8ff449dcfa6e7bb6","label":"Бурак — свёкла"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-scissors',1,2,'MEDIUM','{"text":"Нажніцы"}','[{"image":"asset-493a15e7bda88b07","label":"Нажніцы — ножницы"},{"image":"asset-ef4e3f5079838746","label":"Грабянец — расчёска"},{"image":"asset-27756f050e14a1cb","label":"Сонца — солнце"},{"image":"asset-a73860a05ec07cb9","label":"Дыня — дыня"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-comb',1,2,'HARD','{"text":"Грабянец"}','[{"image":"asset-ef4e3f5079838746","label":"Грабянец — расчёска"},{"image":"asset-b96482290a873ee9","label":"Морква — морковь"},{"image":"asset-3a7bd3e2360a3d29","label":"Яблык — яблоко"},{"image":"asset-54f6d9fbe8ee576f","label":"Шкарпэткі — носки"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-carrot',1,2,'HARD','{"text":"Морква"}','[{"image":"asset-b96482290a873ee9","label":"Морква — морковь"},{"image":"asset-97cfbe87531abe0c","label":"Груша — груша"},{"image":"asset-d6e21286621a8586","label":"Дом — дом"},{"image":"asset-2974744982f08b20","label":"Парасон — зонт"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-pear',1,2,'HARD','{"text":"Груша"}','[{"image":"asset-97cfbe87531abe0c","label":"Груша — груша"},{"image":"asset-dd832404e8eeb907","label":"Агурок — огурец"},{"image":"asset-ff48e511e1638fc3","label":"Гарбуз — тыква"},{"image":"asset-10ca50a8a7148afd","label":"Ручнік — полотенце"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-cucumber',1,2,'HARD','{"text":"Агурок"}','[{"image":"asset-dd832404e8eeb907","label":"Агурок — огурец"},{"image":"asset-e91c254ad58860a0","label":"Бульбіна — картофелина"},{"image":"asset-31a2d5282683edb3","label":"Кавун — арбуз"},{"image":"asset-9fdaa7ee3f13a29e","label":"Дыван — ковёр"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-potato',1,2,'HARD','{"text":"Бульбіна"}','[{"image":"asset-e91c254ad58860a0","label":"Бульбіна — картофелина"},{"image":"asset-de5a1adf4fedcce1","label":"Сняжынка — снежинка"},{"image":"asset-8ff449dcfa6e7bb6","label":"Бурак — свёкла"},{"image":"asset-d32ce7bf0277fd2c","label":"Канапа — диван"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r2-snowflake',1,2,'HARD','{"text":"Сняжынка"}','[{"image":"asset-de5a1adf4fedcce1","label":"Сняжынка — снежинка"},{"image":"asset-27756f050e14a1cb","label":"Сонца — солнце"},{"image":"asset-a73860a05ec07cb9","label":"Дыня — дыня"},{"image":"asset-a9f74d1ec36ebdeb","label":"Гарбата — чай"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-sun',1,3,'EASY','{"image":"asset-27756f050e14a1cb"}','[{"text":"Сонца","label":"Сонца — солнце"},{"text":"Яблык","label":"Яблык — яблоко"},{"text":"Шкарпэткі","label":"Шкарпэткі — носки"},{"text":"Аловак","label":"Аловак — карандаш"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-apple',1,3,'EASY','{"image":"asset-3a7bd3e2360a3d29"}','[{"text":"Яблык","label":"Яблык — яблоко"},{"text":"Дом","label":"Дом — дом"},{"text":"Парасон","label":"Парасон — зонт"},{"text":"Сшытак","label":"Сшытак — тетрадь"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-house',1,3,'EASY','{"image":"asset-d6e21286621a8586"}','[{"text":"Дом","label":"Дом — дом"},{"text":"Гарбуз","label":"Гарбуз — тыква"},{"text":"Ручнік","label":"Ручнік — полотенце"},{"text":"Гузік","label":"Гузік — пуговица"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-pumpkin',1,3,'EASY','{"image":"asset-ff48e511e1638fc3"}','[{"text":"Гарбуз","label":"Гарбуз — тыква"},{"text":"Кавун","label":"Кавун — арбуз"},{"text":"Дыван","label":"Дыван — ковёр"},{"text":"Капялюш","label":"Капялюш — шляпа"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-watermelon',1,3,'EASY','{"image":"asset-31a2d5282683edb3"}','[{"text":"Кавун","label":"Кавун — арбуз"},{"text":"Бурак","label":"Бурак — свёкла"},{"text":"Канапа","label":"Канапа — диван"},{"text":"Сукенка","label":"Сукенка — платье"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-beet',1,3,'EASY','{"image":"asset-8ff449dcfa6e7bb6"}','[{"text":"Бурак","label":"Бурак — свёкла"},{"text":"Дыня","label":"Дыня — дыня"},{"text":"Гарбата","label":"Гарбата — чай"},{"text":"Спадніца","label":"Спадніца — юбка"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-melon',1,3,'MEDIUM','{"image":"asset-a73860a05ec07cb9"}','[{"text":"Дыня","label":"Дыня — дыня"},{"text":"Шкарпэткі","label":"Шкарпэткі — носки"},{"text":"Аловак","label":"Аловак — карандаш"},{"text":"Кашуля","label":"Кашуля — рубашка"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-socks',1,3,'MEDIUM','{"image":"asset-54f6d9fbe8ee576f"}','[{"text":"Шкарпэткі","label":"Шкарпэткі — носки"},{"text":"Парасон","label":"Парасон — зонт"},{"text":"Сшытак","label":"Сшытак — тетрадь"},{"text":"Відэлец","label":"Відэлец — вилка"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-umbrella',1,3,'MEDIUM','{"image":"asset-2974744982f08b20"}','[{"text":"Парасон","label":"Парасон — зонт"},{"text":"Ручнік","label":"Ручнік — полотенце"},{"text":"Гузік","label":"Гузік — пуговица"},{"text":"Талерка","label":"Талерка — тарелка"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-towel',1,3,'MEDIUM','{"image":"asset-10ca50a8a7148afd"}','[{"text":"Ручнік","label":"Ручнік — полотенце"},{"text":"Дыван","label":"Дыван — ковёр"},{"text":"Капялюш","label":"Капялюш — шляпа"},{"text":"Цягнік","label":"Цягнік — поезд"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-rug',1,3,'MEDIUM','{"image":"asset-9fdaa7ee3f13a29e"}','[{"text":"Дыван","label":"Дыван — ковёр"},{"text":"Канапа","label":"Канапа — диван"},{"text":"Сукенка","label":"Сукенка — платье"},{"text":"Ровар","label":"Ровар — велосипед"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-sofa',1,3,'MEDIUM','{"image":"asset-d32ce7bf0277fd2c"}','[{"text":"Канапа","label":"Канапа — диван"},{"text":"Гарбата","label":"Гарбата — чай"},{"text":"Спадніца","label":"Спадніца — юбка"},{"text":"Люстэрка","label":"Люстэрка — зеркало"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-tea',1,3,'MEDIUM','{"image":"asset-a9f74d1ec36ebdeb"}','[{"text":"Гарбата","label":"Гарбата — чай"},{"text":"Аловак","label":"Аловак — карандаш"},{"text":"Кашуля","label":"Кашуля — рубашка"},{"text":"Трускаўка","label":"Трускаўка — клубника"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-pencil',1,3,'MEDIUM','{"image":"asset-13809668fb436386"}','[{"text":"Аловак","label":"Аловак — карандаш"},{"text":"Сшытак","label":"Сшытак — тетрадь"},{"text":"Відэлец","label":"Відэлец — вилка"},{"text":"Цыбуля","label":"Цыбуля — лук"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-notebook',1,3,'MEDIUM','{"image":"asset-b53bcf919f24746d"}','[{"text":"Сшытак","label":"Сшытак — тетрадь"},{"text":"Гузік","label":"Гузік — пуговица"},{"text":"Талерка","label":"Талерка — тарелка"},{"text":"Кніга","label":"Кніга — книга"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-button',1,3,'MEDIUM','{"image":"asset-c3e2d78f3ff33572"}','[{"text":"Гузік","label":"Гузік — пуговица"},{"text":"Капялюш","label":"Капялюш — шляпа"},{"text":"Цягнік","label":"Цягнік — поезд"},{"text":"Ключ","label":"Ключ — ключ"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-hat',1,3,'HARD','{"image":"asset-18e1dd392168f601"}','[{"text":"Капялюш","label":"Капялюш — шляпа"},{"text":"Сукенка","label":"Сукенка — платье"},{"text":"Ровар","label":"Ровар — велосипед"},{"text":"Грыб","label":"Грыб — гриб"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-dress',1,3,'HARD','{"image":"asset-5b612edb571c479d"}','[{"text":"Сукенка","label":"Сукенка — платье"},{"text":"Спадніца","label":"Спадніца — юбка"},{"text":"Люстэрка","label":"Люстэрка — зеркало"},{"text":"Крэсла","label":"Крэсла — стул"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-skirt',1,3,'HARD','{"image":"asset-3abafce5bc548613"}','[{"text":"Спадніца","label":"Спадніца — юбка"},{"text":"Кашуля","label":"Кашуля — рубашка"},{"text":"Трускаўка","label":"Трускаўка — клубника"},{"text":"Гадзіннік","label":"Гадзіннік — часы"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-shirt',1,3,'HARD','{"image":"asset-a52514252adf8606"}','[{"text":"Кашуля","label":"Кашуля — рубашка"},{"text":"Відэлец","label":"Відэлец — вилка"},{"text":"Цыбуля","label":"Цыбуля — лук"},{"text":"Паветраны шар","label":"Паветраны шар — воздушный шар"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-fork',1,3,'HARD','{"image":"asset-8d0c7ac992af2f49"}','[{"text":"Відэлец","label":"Відэлец — вилка"},{"text":"Талерка","label":"Талерка — тарелка"},{"text":"Кніга","label":"Кніга — книга"},{"text":"Ліст дрэва","label":"Ліст дрэва — лист дерева"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-plate',1,3,'HARD','{"image":"asset-3b56c3520006aaeb"}','[{"text":"Талерка","label":"Талерка — тарелка"},{"text":"Цягнік","label":"Цягнік — поезд"},{"text":"Ключ","label":"Ключ — ключ"},{"text":"Падарунак","label":"Падарунак — подарок"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-train',1,3,'EASY','{"image":"asset-116f54c41d0405db"}','[{"text":"Цягнік","label":"Цягнік — поезд"},{"text":"Ровар","label":"Ровар — велосипед"},{"text":"Грыб","label":"Грыб — гриб"},{"text":"Цвік","label":"Цвік — гвоздь"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-bike',1,3,'EASY','{"image":"asset-163c18e0068f0a59"}','[{"text":"Ровар","label":"Ровар — велосипед"},{"text":"Люстэрка","label":"Люстэрка — зеркало"},{"text":"Крэсла","label":"Крэсла — стул"},{"text":"Лыжка","label":"Лыжка — ложка"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-mirror',1,3,'EASY','{"image":"asset-00154761637ca746"}','[{"text":"Люстэрка","label":"Люстэрка — зеркало"},{"text":"Трускаўка","label":"Трускаўка — клубника"},{"text":"Гадзіннік","label":"Гадзіннік — часы"},{"text":"Нажніцы","label":"Нажніцы — ножницы"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-strawberry',1,3,'EASY','{"image":"asset-5e737f891db11754"}','[{"text":"Трускаўка","label":"Трускаўка — клубника"},{"text":"Цыбуля","label":"Цыбуля — лук"},{"text":"Паветраны шар","label":"Паветраны шар — воздушный шар"},{"text":"Грабянец","label":"Грабянец — расчёска"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-onion',1,3,'EASY','{"image":"asset-288971671685b8da"}','[{"text":"Цыбуля","label":"Цыбуля — лук"},{"text":"Кніга","label":"Кніга — книга"},{"text":"Ліст дрэва","label":"Ліст дрэва — лист дерева"},{"text":"Морква","label":"Морква — морковь"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-book',1,3,'EASY','{"image":"asset-92719fe0cf8cd515"}','[{"text":"Кніга","label":"Кніга — книга"},{"text":"Ключ","label":"Ключ — ключ"},{"text":"Падарунак","label":"Падарунак — подарок"},{"text":"Груша","label":"Груша — груша"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-key',1,3,'MEDIUM','{"image":"asset-2c70e12b7a0646f9"}','[{"text":"Ключ","label":"Ключ — ключ"},{"text":"Грыб","label":"Грыб — гриб"},{"text":"Цвік","label":"Цвік — гвоздь"},{"text":"Агурок","label":"Агурок — огурец"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-mushroom',1,3,'MEDIUM','{"image":"asset-5ef2c394d5b63e41"}','[{"text":"Грыб","label":"Грыб — гриб"},{"text":"Крэсла","label":"Крэсла — стул"},{"text":"Лыжка","label":"Лыжка — ложка"},{"text":"Бульбіна","label":"Бульбіна — картофелина"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-chair',1,3,'MEDIUM','{"image":"asset-3d7eb3d3dab17ee5"}','[{"text":"Крэсла","label":"Крэсла — стул"},{"text":"Гадзіннік","label":"Гадзіннік — часы"},{"text":"Нажніцы","label":"Нажніцы — ножницы"},{"text":"Сняжынка","label":"Сняжынка — снежинка"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-clock',1,3,'MEDIUM','{"image":"asset-d8198efa3604d164"}','[{"text":"Гадзіннік","label":"Гадзіннік — часы"},{"text":"Паветраны шар","label":"Паветраны шар — воздушный шар"},{"text":"Грабянец","label":"Грабянец — расчёска"},{"text":"Сонца","label":"Сонца — солнце"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-balloon',1,3,'MEDIUM','{"image":"asset-00477ad8a4431d45"}','[{"text":"Паветраны шар","label":"Паветраны шар — воздушный шар"},{"text":"Ліст дрэва","label":"Ліст дрэва — лист дерева"},{"text":"Морква","label":"Морква — морковь"},{"text":"Яблык","label":"Яблык — яблоко"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-leaf',1,3,'MEDIUM','{"image":"asset-9f91161f43433e49"}','[{"text":"Ліст дрэва","label":"Ліст дрэва — лист дерева"},{"text":"Падарунак","label":"Падарунак — подарок"},{"text":"Груша","label":"Груша — груша"},{"text":"Дом","label":"Дом — дом"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-gift',1,3,'MEDIUM','{"image":"asset-a1954b15a7459a2f"}','[{"text":"Падарунак","label":"Падарунак — подарок"},{"text":"Цвік","label":"Цвік — гвоздь"},{"text":"Агурок","label":"Агурок — огурец"},{"text":"Гарбуз","label":"Гарбуз — тыква"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-nail',1,3,'MEDIUM','{"image":"asset-0ac41a0ec75bfa52"}','[{"text":"Цвік","label":"Цвік — гвоздь"},{"text":"Лыжка","label":"Лыжка — ложка"},{"text":"Бульбіна","label":"Бульбіна — картофелина"},{"text":"Кавун","label":"Кавун — арбуз"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-spoon',1,3,'MEDIUM','{"image":"asset-7f480e744a79953e"}','[{"text":"Лыжка","label":"Лыжка — ложка"},{"text":"Нажніцы","label":"Нажніцы — ножницы"},{"text":"Сняжынка","label":"Сняжынка — снежинка"},{"text":"Бурак","label":"Бурак — свёкла"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-scissors',1,3,'MEDIUM','{"image":"asset-493a15e7bda88b07"}','[{"text":"Нажніцы","label":"Нажніцы — ножницы"},{"text":"Грабянец","label":"Грабянец — расчёска"},{"text":"Сонца","label":"Сонца — солнце"},{"text":"Дыня","label":"Дыня — дыня"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-comb',1,3,'HARD','{"image":"asset-ef4e3f5079838746"}','[{"text":"Грабянец","label":"Грабянец — расчёска"},{"text":"Морква","label":"Морква — морковь"},{"text":"Яблык","label":"Яблык — яблоко"},{"text":"Шкарпэткі","label":"Шкарпэткі — носки"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-carrot',1,3,'HARD','{"image":"asset-b96482290a873ee9"}','[{"text":"Морква","label":"Морква — морковь"},{"text":"Груша","label":"Груша — груша"},{"text":"Дом","label":"Дом — дом"},{"text":"Парасон","label":"Парасон — зонт"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-pear',1,3,'HARD','{"image":"asset-97cfbe87531abe0c"}','[{"text":"Груша","label":"Груша — груша"},{"text":"Агурок","label":"Агурок — огурец"},{"text":"Гарбуз","label":"Гарбуз — тыква"},{"text":"Ручнік","label":"Ручнік — полотенце"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-cucumber',1,3,'HARD','{"image":"asset-dd832404e8eeb907"}','[{"text":"Агурок","label":"Агурок — огурец"},{"text":"Бульбіна","label":"Бульбіна — картофелина"},{"text":"Кавун","label":"Кавун — арбуз"},{"text":"Дыван","label":"Дыван — ковёр"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-potato',1,3,'HARD','{"image":"asset-e91c254ad58860a0"}','[{"text":"Бульбіна","label":"Бульбіна — картофелина"},{"text":"Сняжынка","label":"Сняжынка — снежинка"},{"text":"Бурак","label":"Бурак — свёкла"},{"text":"Канапа","label":"Канапа — диван"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r3-snowflake',1,3,'HARD','{"image":"asset-de5a1adf4fedcce1"}','[{"text":"Сняжынка","label":"Сняжынка — снежинка"},{"text":"Сонца","label":"Сонца — солнце"},{"text":"Дыня","label":"Дыня — дыня"},{"text":"Гарбата","label":"Гарбата — чай"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-zyuzya-bike',1,4,'EASY','{"image":"asset-79de093da969619a"}','[{"text":"Зюзя едзе на ровары","label":"Зюзя едет на велосипеде"},{"text":"Зюзя рамантуе ровар","label":"Зюзя ремонтирует велосипед"},{"text":"Зюзя едзе на санках","label":"Зюзя едет на санках"},{"text":"Зюзя нясе ровар","label":"Зюзя несёт велосипед"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-rabbit-tea',1,4,'EASY','{"image":"asset-1b9a6f03367bbe49"}','[{"text":"Трус п’е гарбату","label":"Кролик пьёт чай"},{"text":"Трус гатуе гарбату","label":"Кролик готовит чай"},{"text":"Трус нясе гарбату","label":"Кролик несёт чай"},{"text":"Трус разліў гарбату","label":"Кролик разлил чай"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-hedgehog-umbrella',2,4,'EASY','{"image":"asset-fe949f2902a31ef6"}','[{"text":"Вожык стаіць пад парасонам","label":"Ёжик стоит под зонтом"},{"text":"Вожык рамантуе парасон","label":"Ёжик ремонтирует зонт"},{"text":"Вожык сядзіць на парасоне","label":"Ёжик сидит на зонте"},{"text":"Вожык малюе парасон","label":"Ёжик рисует зонт"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-squirrel-watermelon',1,4,'EASY','{"image":"asset-d7d4fb31a56fe7bd"}','[{"text":"Вавёрка есць кавун","label":"Белка ест арбуз"},{"text":"Вавёрка нясе кавун","label":"Белка несёт арбуз"},{"text":"Вавёрка малюе кавун","label":"Белка рисует арбуз"},{"text":"Вавёрка хавае кавун","label":"Белка прячет арбуз"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-duck-train',1,4,'EASY','{"image":"asset-b7327c82c9a863d2"}','[{"text":"Качка едзе ў цягніку","label":"Утка едет в поезде"},{"text":"Качка чакае цягнік","label":"Утка ждёт поезд"},{"text":"Качка малюе цягнік","label":"Утка рисует поезд"},{"text":"Качка бяжыць за цягніком","label":"Утка бежит за поездом"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-monster-mirror',1,4,'EASY','{"image":"asset-2e2c0ed8e1d8dde6"}','[{"text":"Пачвара глядзіць у люстэрка","label":"Чудовище смотрит в зеркало"},{"text":"Пачвара нясе люстэрка","label":"Чудовище несёт зеркало"},{"text":"Пачвара мые люстэрка","label":"Чудовище моет зеркало"},{"text":"Пачвара хавае люстэрка","label":"Чудовище прячет зеркало"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-snail-strawberry',1,4,'MEDIUM','{"image":"asset-5a5aef3593e6e5a7"}','[{"text":"Слімак есць трускаўку","label":"Улитка ест клубнику"},{"text":"Слімак малюе трускаўку","label":"Улитка рисует клубнику"},{"text":"Слімак нясе трускаўку","label":"Улитка несёт клубнику"},{"text":"Слімак хавае трускаўку","label":"Улитка прячет клубнику"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-bear-book',1,4,'MEDIUM','{"image":"asset-e2d9c59723c96c31"}','[{"text":"Мядзведзь чытае кнігу","label":"Медведь читает книгу"},{"text":"Мядзведзь нясе кнігу","label":"Медведь несёт книгу"},{"text":"Мядзведзь хавае кнігу","label":"Медведь прячет книгу"},{"text":"Мядзведзь малюе кнігу","label":"Медведь рисует книгу"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-fox-gift',1,4,'MEDIUM','{"image":"asset-e16b80f5f2ac683a"}','[{"text":"Ліса нясе падарунак","label":"Лиса несёт подарок"},{"text":"Ліса адкрывае падарунак","label":"Лиса открывает подарок"},{"text":"Ліса хавае падарунак","label":"Лиса прячет подарок"},{"text":"Ліса малюе падарунак","label":"Лиса рисует подарок"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-owl-clock',1,4,'MEDIUM','{"image":"asset-4f4cbf19806d1c60"}','[{"text":"Сава глядзіць на гадзіннік","label":"Сова смотрит на часы"},{"text":"Сава рамантуе гадзіннік","label":"Сова ремонтирует часы"},{"text":"Сава хавае гадзіннік","label":"Сова прячет часы"},{"text":"Сава нясе гадзіннік","label":"Сова несёт часы"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-frog-umbrella',2,4,'MEDIUM','{"image":"asset-1c43c430f0ea5c74"}','[{"text":"Жаба стаіць пад парасонам","label":"Лягушка стоит под зонтом"},{"text":"Жаба малюе парасон","label":"Лягушка рисует зонт"},{"text":"Жаба рамантуе парасон","label":"Лягушка ремонтирует зонт"},{"text":"Жаба сядзіць на парасоне","label":"Лягушка сидит на зонте"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-rabbit-bike',1,4,'MEDIUM','{"image":"asset-4b5b85d970f69705"}','[{"text":"Трус едзе на ровары","label":"Кролик едет на велосипеде"},{"text":"Трус нясе ровар","label":"Кролик несёт велосипед"},{"text":"Трус рамантуе ровар","label":"Кролик ремонтирует велосипед"},{"text":"Трус малюе ровар","label":"Кролик рисует велосипед"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-bear-tea',1,4,'MEDIUM','{"image":"asset-3a087455c3197993"}','[{"text":"Мядзведзь п’е гарбату","label":"Медведь пьёт чай"},{"text":"Мядзведзь нясе гарбату","label":"Медведь несёт чай"},{"text":"Мядзведзь гатуе гарбату","label":"Медведь готовит чай"},{"text":"Мядзведзь разліў гарбату","label":"Медведь разлил чай"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-fox-mirror',1,4,'MEDIUM','{"image":"asset-414b9bcdada7dba1"}','[{"text":"Ліса глядзіць у люстэрка","label":"Лиса смотрит в зеркало"},{"text":"Ліса нясе люстэрка","label":"Лиса несёт зеркало"},{"text":"Ліса мые люстэрка","label":"Лиса моет зеркало"},{"text":"Ліса хавае люстэрка","label":"Лиса прячет зеркало"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-squirrel-book',1,4,'MEDIUM','{"image":"asset-8a9f5d792ff1ce92"}','[{"text":"Вавёрка чытае кнігу","label":"Белка читает книгу"},{"text":"Вавёрка хавае кнігу","label":"Белка прячет книгу"},{"text":"Вавёрка нясе кнігу","label":"Белка несёт книгу"},{"text":"Вавёрка малюе кнігу","label":"Белка рисует книгу"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-hedgehog-gift',1,4,'MEDIUM','{"image":"asset-88fbb5465f8b03b8"}','[{"text":"Вожык нясе падарунак","label":"Ёжик несёт подарок"},{"text":"Вожык адкрывае падарунак","label":"Ёжик открывает подарок"},{"text":"Вожык хавае падарунак","label":"Ёжик прячет подарок"},{"text":"Вожык малюе падарунак","label":"Ёжик рисует подарок"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-duck-watermelon',1,4,'HARD','{"image":"asset-2311482cc5164ce7"}','[{"text":"Качка есць кавун","label":"Утка ест арбуз"},{"text":"Качка нясе кавун","label":"Утка несёт арбуз"},{"text":"Качка малюе кавун","label":"Утка рисует арбуз"},{"text":"Качка хавае кавун","label":"Утка прячет арбуз"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-monster-bike',1,4,'HARD','{"image":"asset-18b9b3f189690085"}','[{"text":"Пачвара едзе на ровары","label":"Чудовище едет на велосипеде"},{"text":"Пачвара нясе ровар","label":"Чудовище несёт велосипед"},{"text":"Пачвара рамантуе ровар","label":"Чудовище ремонтирует велосипед"},{"text":"Пачвара малюе ровар","label":"Чудовище рисует велосипед"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-owl-book',1,4,'HARD','{"image":"asset-edc28a477ed4baa8"}','[{"text":"Сава чытае кнігу","label":"Сова читает книгу"},{"text":"Сава нясе кнігу","label":"Сова несёт книгу"},{"text":"Сава хавае кнігу","label":"Сова прячет книгу"},{"text":"Сава малюе кнігу","label":"Сова рисует книгу"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-frog-train',1,4,'HARD','{"image":"asset-6aef77ae0cc3122f"}','[{"text":"Жаба едзе ў цягніку","label":"Лягушка едет в поезде"},{"text":"Жаба чакае цягнік","label":"Лягушка ждёт поезд"},{"text":"Жаба малюе цягнік","label":"Лягушка рисует поезд"},{"text":"Жаба бяжыць за цягніком","label":"Лягушка бежит за поездом"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-snail-tea',2,4,'HARD','{"image":"asset-5c23aa4a0e857e6a"}','[{"text":"Слімак п’е гарбату","label":"Улитка пьёт чай"},{"text":"Слімак нясе гарбату","label":"Улитка несёт чай"},{"text":"Слімак гатуе гарбату","label":"Улитка готовит чай"},{"text":"Слімак разліў гарбату","label":"Улитка разлила чай"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;
insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values('be-ru','r4-zyuzya-book',1,4,'HARD','{"image":"asset-ba2b6c1ece0279aa"}','[{"text":"Зюзя чытае кнігу","label":"Зюзя читает книгу"},{"text":"Зюзя хавае кнігу","label":"Зюзя прячет книгу"},{"text":"Зюзя нясе кнігу","label":"Зюзя несёт книгу"},{"text":"Зюзя малюе кнігу","label":"Зюзя рисует книгу"}]',0,'DRAFT',null,null,null) on conflict(language_pack,content_key,content_version) do nothing;


update game_private.settings set allow_draft_content=true where id;

commit;
