import { test } from "node:test";
import assert from "node:assert/strict";
import { qrMatrix, qrDataUrl } from "./qr.mjs";
test("QR has version 6 dimensions, finder patterns, quiet zone and guarded capacity", () => {
  const matrix = qrMatrix("https://example.test/#/join/ABCDEF12");
  assert.equal(matrix.length, 41);
  for (const [x, y] of [
    [3, 3],
    [37, 3],
    [3, 37],
  ]) {
    assert.equal(matrix[y][x], true);
    assert.equal(matrix[y - 2][x], false);
    assert.equal(matrix[y - 3][x], true);
    assert.equal(matrix[y - 4]?.[x] ?? false, false);
  }
  assert.equal(matrix[33][8], true);
  assert.ok(
    decodeURIComponent(qrDataUrl("hello")).includes('viewBox="0 0 49 49"'),
  );
  assert.throws(() => qrMatrix("a".repeat(135)), RangeError);
  assert.doesNotThrow(() => qrMatrix("a".repeat(134)));
});
test("QR codewords decode byte payload and satisfy all Reed–Solomon syndromes", () => {
  const text = "https://example.test/#/join/ABCDEF12",
    matrix = qrMatrix(text),
    reserved = Array.from({ length: 41 }, () => Array(41).fill(false));
  // Function modules defined by QR Model 2 v6 layout, independent from drawing.
  for (let y = 0; y < 41; y++)
    for (let x = 0; x < 41; x++)
      reserved[y][x] =
        (x <= 8 && y <= 8) ||
        (x >= 33 && y <= 8) ||
        (x <= 8 && y >= 33) ||
        x === 6 ||
        y === 6 ||
        (x >= 32 && x <= 36 && y >= 32 && y <= 36);
  const bits = [];
  let up = true;
  for (let x = 40; x > 0; x -= 2) {
    if (x === 6) x--;
    for (let n = 0; n < 41; n++) {
      const y = up ? 40 - n : n;
      for (const col of [x, x - 1])
        if (!reserved[y][col])
          bits.push(Number(matrix[y][col] !== ((col + y) % 2 === 0)));
    }
    up = !up;
  }
  assert.equal(bits.length, 1383); // 172 codewords + 7 remainder bits.
  const words = [];
  for (let n = 0; n < 172; n++)
    words.push(bits.slice(n * 8, n * 8 + 8).reduce((a, b) => a * 2 + b, 0));
  const blocks = [[], []];
  for (let n = 0; n < 136; n++) blocks[n % 2].push(words[n]);
  const data = blocks.flat(),
    dataBits = data.flatMap((byte) =>
      Array.from({ length: 8 }, (_, i) => (byte >>> (7 - i)) & 1),
    );
  const integer = (a, b) => dataBits.slice(a, b).reduce((n, v) => n * 2 + v, 0);
  assert.equal(integer(0, 4), 4);
  assert.equal(integer(4, 12), new TextEncoder().encode(text).length);
  const decoded = [];
  for (let i = 12; i < 12 + text.length * 8; i += 8)
    decoded.push(integer(i, i + 8));
  assert.equal(new TextDecoder().decode(new Uint8Array(decoded)), text);
  for (let n = 136; n < 172; n++) blocks[n % 2].push(words[n]);
  // GF(256) exponent/log tables use QR's primitive polynomial 0x11d.
  const exp = [],
    log = [];
  let value = 1;
  for (let n = 0; n < 255; n++) {
    exp[n] = value;
    log[value] = n;
    value <<= 1;
    if (value & 256) value ^= 0x11d;
  }
  for (const block of blocks)
    for (let root = 0; root < 18; root++) {
      let result = 0;
      for (const byte of block)
        result = (result ? exp[(log[result] + root) % 255] : 0) ^ byte;
      assert.equal(result, 0, `syndrome ${root}`);
    }
});
