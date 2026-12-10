import {test} from 'node:test';import assert from 'node:assert/strict';import {rounds,score,canAnswer,rank,percentages} from './engine.mjs';
test('40 cards, 100 points, 22:30 nominal',()=>{assert.equal(rounds.reduce((s,r)=>s+r.questions,0),40);assert.equal(rounds.reduce((s,r)=>s+r.points*r.questions,0),100);assert.equal(rounds.reduce((s,r)=>s+r.seconds*r.questions,0),1350);});
test('all questions score by round',()=>{for(let r=1;r<=4;r++){assert.equal(score(r,true),r);assert.equal(score(r,false),0);}});
test('soft deadline and no second answer',()=>{assert.equal(canAnswer('OVERTIME',false),true);assert.equal(canAnswer('ACTIVE',true),false);assert.equal(canAnswer('REVEAL',false),false);});
test('shared rank',()=>assert.deepEqual(rank([{score:4},{score:7},{score:7},{score:1}]).map(x=>x.place),[1,1,3,4]));
test('percentages',()=>{assert.deepEqual(percentages([0,0,0,0]),[0,0,0,0]);assert.deepEqual(percentages([2,1,1,0]),[50,25,25,0]);});
