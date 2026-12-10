import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reviewedArt } from './reviewed-art.mjs';

test('reviewed art covers all 44 vocabulary objects and all 22 scenes without sketch fallback', () => {
  const catalog = JSON.parse(readFileSync(new URL('../content/catalog.json', import.meta.url)));
  const objects = catalog.questions.filter(q => q.round === 3).map(q => q.prompt.image);
  assert.equal(objects.length, 44);
  assert.ok(objects.every(id => reviewedArt[id]));
  const scenes = catalog.questions.filter(q => q.round === 4).map(q => q.prompt.image);
  assert.equal(scenes.filter(id => reviewedArt[id]).length, 22);
  assert.equal(Object.keys(reviewedArt).length, 66);
  assert.equal(new Set(Object.values(reviewedArt).map(a => a.file + ':' + a.viewBox.join(','))).size, 66);
  for (const [id, art] of Object.entries(reviewedArt)) {
    assert.match(id, /^asset-[a-f0-9]{16}$/);
    assert.match(art.file, /^atlas-[a-z]+-v1\.png$/);
    const png = readFileSync(new URL(`../public/art/${art.file}`, import.meta.url));
    assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), art.width);
    assert.equal(png.readUInt32BE(20), art.height);
    const [x,y,w,h] = art.viewBox;
    assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0);
    assert.ok(x+w <= art.width && y+h <= art.height);
    assert.deepEqual(Object.keys(art).sort(), ['file','height','viewBox','width']);
  }
});
