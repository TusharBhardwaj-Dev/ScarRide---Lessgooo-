/* eslint-disable @typescript-eslint/no-non-null-assertion -- every index below is inside a table or grid of known size */
/**
 * A small QR code maker for tickets and shared links: bytes, error level M, up to 106 bytes
 * (versions 1 to 6). Written here so that no ticket text goes to an outside service.
 */
const EC_PER_BLOCK = [10, 16, 26, 18, 24, 16];
const BLOCKS = [1, 1, 1, 2, 2, 4];
const TOTAL = [26, 44, 70, 100, 134, 172];

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = EXP[i + 255] = x;
  LOG[x] = i;
  x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
}
const mul = (a: number, b: number) => (a && b ? EXP[LOG[a]! + LOG[b]!]! : 0);

/** Reed-Solomon check bytes for one block. */
export function errorBytes(data: readonly number[], count: number): number[] {
  let gen = [1];
  for (let i = 0; i < count; i++) {
    const next = new Array<number>(gen.length + 1).fill(0);
    gen.forEach((g, j) => {
      next[j]! ^= g;
      next[j + 1]! ^= mul(g, EXP[i]!);
    });
    gen = next;
  }
  const rem = new Array<number>(count).fill(0);
  for (const b of data) {
    const factor = b ^ rem.shift()!;
    rem.push(0);
    for (let j = 0; j < count; j++) rem[j]! ^= mul(gen[j + 1]!, factor);
  }
  return rem;
}

const MASKS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

/** The 15 format bits for level M and a mask. */
export function formatBits(mask: number): number {
  let rem = mask;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
  return ((mask << 10) | rem) ^ 0x5412;
}

function penalty(m: boolean[][]): number {
  const n = m.length;
  let score = 0;
  const lines = [...m, ...Array.from({ length: n }, (_, c) => m.map((row) => row[c]!))];
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && line[i] === line[i - 1]) run++;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    const s = line.map(Number).join('');
    for (const p of ['10111010000', '00001011101'])
      for (let i = s.indexOf(p); i >= 0; i = s.indexOf(p, i + 1)) score += 40;
  }
  for (let r = 0; r < n - 1; r++)
    for (let c = 0; c < n - 1; c++)
      if (m[r]![c] === m[r]![c + 1] && m[r]![c] === m[r + 1]![c] && m[r]![c] === m[r + 1]![c + 1])
        score += 3;
  const dark = m.flat().filter(Boolean).length / (n * n);
  return score + Math.floor(Math.abs(dark * 100 - 50) / 5) * 10;
}

/** Rows of dark (true) and light modules, without the quiet zone (leave 4 modules around it). */
export function qrCode(text: string): boolean[][] {
  const bytes = [...new TextEncoder().encode(text)];
  const v = TOTAL.findIndex((t, i) => bytes.length + 2 <= t - EC_PER_BLOCK[i]! * BLOCKS[i]!);
  if (v < 0) throw new RangeError('Too long for this QR code');
  const capacity = TOTAL[v]! - EC_PER_BLOCK[v]! * BLOCKS[v]!;

  const bits = [0, 1, 0, 0];
  const push = (x: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((x >> i) & 1);
  };
  push(bytes.length, 8);
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, capacity * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);

  // Blocks of data, each with its own check bytes, interleaved.
  const per = Math.floor(capacity / BLOCKS[v]!);
  const long = capacity % BLOCKS[v]!;
  const blocks: number[][] = [];
  for (let i = 0, at = 0; i < BLOCKS[v]!; i++) {
    const len = per + (i >= BLOCKS[v]! - long ? 1 : 0);
    blocks.push(data.slice(at, (at += len)));
  }
  const checks = blocks.map((b) => errorBytes(b, EC_PER_BLOCK[v]!));
  const words: number[] = [];
  for (const set of [blocks, checks])
    for (let i = 0; i < Math.max(...set.map((b) => b.length)); i++)
      for (const b of set) if (i < b.length) words.push(b[i]!);

  const n = 21 + v * 4;
  const grid: (boolean | null)[][] = Array.from({ length: n }, () =>
    new Array<boolean | null>(n).fill(null),
  );
  const put = (r: number, c: number, dark: boolean) => {
    if (r >= 0 && c >= 0 && r < n && c < n) grid[r]![c] = dark;
  };
  const square = (r0: number, c0: number, reach: number, dark: (d: number) => boolean) => {
    for (let r = -reach; r <= reach; r++)
      for (let c = -reach; c <= reach; c++)
        put(r0 + r, c0 + c, dark(Math.max(Math.abs(r), Math.abs(c))));
  };
  for (let i = 8; i < n - 8; i++) {
    put(6, i, i % 2 === 0);
    put(i, 6, i % 2 === 0);
  }
  for (const [r, c] of [
    [3, 3],
    [3, n - 4],
    [n - 4, 3],
  ] as const)
    square(r, c, 4, (d) => d !== 2 && d !== 4);
  if (v > 0) square(n - 7, n - 7, 2, (d) => d !== 1);
  // Format places are filled in later; hold them so that data goes around.
  const format = (bitsOf: number) => {
    for (let i = 0; i < 15; i++) {
      const dark = ((bitsOf >> i) & 1) === 1;
      if (i < 8) put(8, n - 1 - i, dark);
      else put(n - 15 + i, 8, dark);
      if (i < 6) put(i, 8, dark);
      else if (i < 8) put(i + 1, 8, dark);
      else if (i === 8) put(8, 7, dark);
      else put(8, 14 - i, dark);
    }
    put(n - 8, 8, true);
  };
  format(0);

  const free: [number, number][] = [];
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right--;
    for (let i = 0; i < n; i++)
      for (const c of [right, right - 1]) {
        const r = up ? n - 1 - i : i;
        if (grid[r]![c] === null) free.push([r, c]);
      }
  }
  let best: boolean[][] | undefined;
  let least = Infinity;
  MASKS.forEach((mask, k) => {
    free.forEach(([r, c], i) => {
      const bit = ((words[i >> 3] ?? 0) >> (7 - (i & 7))) & 1;
      grid[r]![c] = (bit === 1) !== mask(r, c);
    });
    format(formatBits(k));
    const m = grid.map((row) => row.map(Boolean));
    const p = penalty(m);
    if (p < least) [best, least] = [m, p];
  });
  return best!;
}
