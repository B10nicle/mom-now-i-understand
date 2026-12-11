do $$ begin
  if not exists(select 1 from public.players where id='00000000-0000-4000-8000-000000000003' and name='Игрок до обновления' and recovery_hash='upgrade-sentinel')
    then raise exception 'Upgrade lost existing player data'; end if;
  if not exists(select 1 from public.game_questions where id='00000000-0000-4000-8000-000000000007' and prompt='{"text":"Upgrade sentinel"}'::jsonb and correct_slot=0)
    then raise exception 'Upgrade changed immutable question snapshot'; end if;
  if not exists(select 1 from public.player_scores where player_id='00000000-0000-4000-8000-000000000003' and score=1)
    then raise exception 'Upgrade changed existing answer or score'; end if;
end $$;
-- Remove only the test fixture, preserving the migrated schema and history.
delete from public.player_answers where game_id='00000000-0000-4000-8000-000000000005';
delete from public.game_questions where game_id='00000000-0000-4000-8000-000000000005';
delete from public.game_roster where game_id='00000000-0000-4000-8000-000000000005';
delete from public.games where id='00000000-0000-4000-8000-000000000005';
delete from public.players where id='00000000-0000-4000-8000-000000000003';
delete from public.room_signals where room_id='00000000-0000-4000-8000-000000000001';
delete from public.rooms where id='00000000-0000-4000-8000-000000000001';
delete from public.questions where id='00000000-0000-4000-8000-000000000006';
