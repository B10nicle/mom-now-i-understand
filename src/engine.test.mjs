import {test} from 'node:test';import assert from 'node:assert/strict';import {rounds,score,canAnswer,rank,percentages} from './engine.mjs';
test('44 cards, 100 points, 24:45 nominal',()=>{assert.equal(rounds.reduce((s,r)=>s+r.warmup+r.questions,0),44);assert.equal(rounds.reduce((s,r)=>s+r.points*r.questions,0),100);assert.equal(rounds.reduce((s,r)=>s+r.seconds*(r.questions+r.warmup),0),1485);});
test('score and warmup',()=>{for(let r=1;r<=4;r++){assert.equal(score(r,false,true),r);assert.equal(score(r,true,true),0);assert.equal(score(r,false,false),0);}});
test('soft deadline and no second answer',()=>{assert.equal(canAnswer('OVERTIME',false),true);assert.equal(canAnswer('ACTIVE',true),false);assert.equal(canAnswer('REVEAL',false),false);});
test('shared rank',()=>assert.deepEqual(rank([{score:4},{score:7},{score:7},{score:1}]).map(x=>x.place),[1,1,3,4]));
test('percentages',()=>{assert.deepEqual(percentages([0,0,0,0]),[0,0,0,0]);assert.deepEqual(percentages([2,1,1,0]),[50,25,25,0]);});
