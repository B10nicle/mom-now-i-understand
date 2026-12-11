-- Existing room, player, game and immutable question snapshot under schema 004.
insert into public.rooms(id,code,host_id) values
 ('00000000-0000-4000-8000-000000000001','UPGRADE1','00000000-0000-4000-8000-000000000002');
insert into public.players(id,room_id,auth_id,name,avatar,recovery_hash) values
 ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004','Игрок до обновления','fox','upgrade-sentinel');
insert into public.games(id,room_id) values
 ('00000000-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000001');
insert into public.game_roster(game_id,player_id) values
 ('00000000-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000003');
insert into public.questions(id,language_pack,round,difficulty,prompt,options,correct_slot,content_key,content_version) values
 ('00000000-0000-4000-8000-000000000006','be-ru',1,'EASY','{"text":"Upgrade sentinel"}', '[{"text":"a"},{"text":"b"},{"text":"c"},{"text":"d"}]',0,'upgrade-sentinel',1);
insert into public.game_questions(id,game_id,question_id,round,position,prompt,options,correct_slot,closed_at) select
 '00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000005',id,round,1,prompt,options,correct_slot,now()
 from public.questions where id='00000000-0000-4000-8000-000000000006';
insert into public.player_answers(game_id,game_question_id,player_id,slot) values
 ('00000000-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000003',0);
