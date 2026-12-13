import {test,expect} from '@playwright/test';
import {gameState,code,mockGame} from './qa-fixture.mjs';
import {readFileSync} from 'node:fs';
const catalog=JSON.parse(readFileSync(new URL('../../content/catalog.json',import.meta.url)));
for(const round of [1,2,3,4])for(const reveal of [false,true])test(`QA-60: round ${round} ${reveal?'reveal':'active'} fits 1280x600`,async({page})=>{
  await page.setViewportSize({width:1280,height:600});
  const card=catalog.questions.find(q=>q.round===round);
  const state=gameState({round,status:reveal?'ANSWER_REVEAL':'QUESTION_ACTIVE'});
  state.question.prompt=card.prompt;state.question.options=card.options;
  if(reveal){state.question.correctSlot=card.correctSlot;state.question.percentages=[25,25,25,25];}
  await mockGame(page,state);await page.goto(`/#/screen/${code}`);
  const tiles=page.locator('.answers article');await expect(tiles).toHaveCount(4);
  for(const tile of await tiles.all()){
    const box=await tile.boundingBox();expect(box.y).toBeGreaterThanOrEqual(0);expect(box.y+box.height).toBeLessThanOrEqual(600);
  }
  const scene=page.locator('.scene .illustration');if(round>=3)await expect(scene).toBeVisible();
});
