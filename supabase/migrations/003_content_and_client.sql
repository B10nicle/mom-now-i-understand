begin;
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
commit;
