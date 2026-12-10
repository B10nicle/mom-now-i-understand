// QR Code Model 2, version 6, error correction L, byte mode, fixed mask 0.
// Fixed version keeps the encoder small; long URLs retain the visible link.
const size = 41;
function multiply(x, y) {
  let result = 0;
  for (let i = 7; i >= 0; i--) {
    result = (result << 1) ^ ((result >>> 7) * 0x11d);
    result ^= ((y >>> i) & 1) * x;
  }
  return result;
}
function parity(data, degree = 18) {
  const divisor = new Uint8Array(degree);
  divisor[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      divisor[j] = multiply(divisor[j], root);
      if (j + 1 < degree) divisor[j] ^= divisor[j + 1];
    }
    root = multiply(root, 2);
  }
  const result = new Uint8Array(degree);
  for (const byte of data) {
    const factor = byte ^ result[0];
    result.copyWithin(0, 1);
    result[degree - 1] = 0;
    for (let j = 0; j < degree; j++) result[j] ^= multiply(divisor[j], factor);
  }
  return [...result];
}
export function qrMatrix(text) {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > 134)
    throw new RangeError("QR link exceeds 134 UTF-8 bytes");
  const bits = [];
  function append(value, count) {
    for (let i = count - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  }
  append(4, 4);
  append(bytes.length, 8);
  for (const byte of bytes) append(byte, 8);
  append(0, Math.min(4, 1088 - bits.length));
  while (bits.length % 8) bits.push(0);
  let pad = 0;
  while (bits.length < 1088) append(pad++ % 2 ? 0x11 : 0xec, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8)
    data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  const blocks = [data.slice(0, 68), data.slice(68)];
  const checks = blocks.map((block) => parity(block));
  const words = [];
  for (let i = 0; i < 68; i++) for (const block of blocks) words.push(block[i]);
  for (let i = 0; i < 18; i++) for (const check of checks) words.push(check[i]);
  const matrix = Array.from({ length: size }, () => Array(size).fill(false));
  const reserved = Array.from({ length: size }, () => Array(size).fill(false));
  function set(x, y, value) {
    if (x >= 0 && y >= 0 && x < size && y < size) {
      matrix[y][x] = !!value;
      reserved[y][x] = true;
    }
  }
  for (const [cx, cy] of [
    [3, 3],
    [37, 3],
    [3, 37],
  ]) {
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, distance !== 2 && distance !== 4);
      }
  }
  for (let i = 8; i < size - 8; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++)
      set(34 + dx, 34 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  // Format: EC level L (01), mask 0 (000), BCH(15,5), XOR 0x5412.
  const formatData = 8;
  let remainder = formatData;
  for (let i = 0; i < 10; i++)
    remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
  const format = ((formatData << 10) | remainder) ^ 0x5412;
  const bit = (i) => (format >>> i) & 1;
  for (let i = 0; i <= 5; i++) set(8, i, bit(i));
  set(8, 7, bit(6));
  set(8, 8, bit(7));
  set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
  set(8, size - 8, true);
  let index = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < size; vertical++) {
      const upward = ((right + 1) & 2) === 0;
      const y = upward ? size - 1 - vertical : vertical;
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        if (reserved[y][x]) continue;
        const value =
          index < words.length * 8
            ? ((words[index >>> 3] >>> (7 - (index & 7))) & 1) !== 0
            : false;
        matrix[y][x] = value !== ((x + y) % 2 === 0);
        index++;
      }
    }
  }
  return matrix;
}
export function qrDataUrl(text) {
  const matrix = qrMatrix(text);
  const path = matrix
    .flatMap((row, y) =>
      row.flatMap((dark, x) => (dark ? [`M${x + 4},${y + 4}h1v1h-1z`] : [])),
    )
    .join("");
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 49 49" shape-rendering="crispEdges"><path fill="white" d="M0 0h49v49H0z"/><path fill="black" d="${path}"/></svg>`)}`;
}
