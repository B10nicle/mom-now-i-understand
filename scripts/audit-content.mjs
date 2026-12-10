import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { validateCatalog } from './catalog-lib.mjs';
import { reviewedArt } from '../src/reviewed-art.mjs';
const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const lexicon = read('../content/audit/lexicon.json');
const scenes = read('../content/audit/scenes.json');
export function auditContent(catalog) {
  validateCatalog(catalog);
  assert.equal(lexicon.length,44);
  assert.equal(scenes.length,22);
  const words = new Map(lexicon.map(x=>[x.key,x]));
  const meanings = new Map(lexicon.map(x=>[`${x.be} — ${x.ru}`,x]));
  const sceneMap = new Map(scenes.map(x=>[x.key,x]));
  const images = new Set();
  for (const q of catalog.questions) {
    const item = (q.round === 4 ? sceneMap : words).get(q.key.slice(3));
    assert.ok(item,`No independent editorial reference for ${q.key}`);
    const correct = q.options[q.correctSlot];
    if(q.round===1) {
      assert.equal(q.prompt.text,item.be,q.key);
      assert.equal(correct.text,item.ru,q.key);
    } else if(q.round===2) {
      assert.equal(q.prompt.text,item.be,q.key);
      assert.equal(correct.image,item.image,q.key);
    } else {
      assert.equal(q.prompt.image,item.image,q.key);
      assert.equal(correct.text,item.be,q.key);
      if(q.round===4) assert.equal(correct.label,item.ru,q.key);
    }
    if(q.round!==4) for(const option of q.options) {
      const meaning=meanings.get(option.label);
      assert.ok(meaning,`Unknown/mismatched translation ${q.key}: ${option.label}`);
      if(q.round===1) assert.equal(option.text,meaning.ru,q.key);
      if(q.round===2) assert.equal(option.image,meaning.image,q.key);
      if(q.round===3) assert.equal(option.text,meaning.be,q.key);
    }
    for(const part of [q.prompt,...q.options]) if(part.image) {
      images.add(part.image);
      assert.ok(reviewedArt[part.image],`Unfinished SVG fallback: ${q.key}/${part.image}`);
    }
    for(const option of q.options) {
      assert.ok(option.label?.trim(),`Missing reveal translation ${q.key}`);
      assert.notEqual(option.label,'Улитка разлил чай',q.key);
      if(q.round>=3) assert.ok(!/[иъщ]/i.test(option.text),`Russian-only letter in Belarusian option ${q.key}`);
    }
    if(q.key==='r4-hedgehog-umbrella'||q.key==='r4-frog-umbrella')
      assert.ok(!q.options.some(o=>o.text.includes('нясе парасон')),`Ambiguous standing/carrying distractor ${q.key}`);
  }
  assert.equal(catalog.questions.length,154);
  assert.equal(images.size,66);
  const counts=[1,2,3,4].map(round=>catalog.questions.filter(q=>q.round===round).length);
  assert.deepEqual(counts,[44,44,44,22]);
  const formalPending=catalog.questions.filter(q=>q.review.status!=='APPROVED').length;
  return {cards:154,rounds:counts,completeImages:images.size,formalPending,productionReady:formalPending===0};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const report=auditContent(read('../content/catalog.json'));
  console.log(JSON.stringify(report,null,2));
  if(process.argv.includes('--production')&&!report.productionReady) {
    console.error(`Production content gate BLOCKED: ${report.formalPending} cards still require genuine native-speaker approval; AI review is not that approval.`);
    process.exitCode=1;
  }
}
