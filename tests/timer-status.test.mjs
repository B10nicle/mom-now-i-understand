import {test} from 'node:test';
import assert from 'node:assert/strict';
import {secondsLeft,secondsLabel,hostPhase} from '../src/presentation.mjs';
test('a stale rendering tick cannot add a second to a fresh server duration',()=>{
  assert.equal(secondsLeft('2026-01-01T00:00:45Z','2026-01-01T00:00:00Z',1000250,1000000),45);
});
test('seconds use Russian plural forms; host phases distinguish final and legacy cards',()=>{
  assert.deepEqual([0,1,2,5,11,21,22].map(secondsLabel),['0 секунд','1 секунда','2 секунды','5 секунд','11 секунд','21 секунда','22 секунды']);
  assert.equal(hostPhase({status:'FINAL_RESULTS'}),'Итоги игры');assert.equal(hostPhase({status:'FINISHED'}),'Игра завершена');
  assert.equal(hostPhase({status:'QUESTION_ACTIVE',position:0,question:{}}),'Незачётный вопрос');
});
