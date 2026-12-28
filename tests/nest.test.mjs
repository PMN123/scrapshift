import test from 'node:test';
import assert from 'node:assert/strict';
import { plan } from '../web/src/nest.mjs';

function sheet(specs, extra = {}) {
  const pieces = specs.map(([w, h, rotate = false, rush = false], i) => ({
    key: 'P' + i + '.1', id: 'P' + i, w, h, rotate, rush
  }));
  return { cols: 4, rows: 4, pitch: 10, pad: 0, blocked: [], pieces, ...extra };
}

function random(seed) {
  return n => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
}

// Independent cell-by-cell check. Never share the solver's prefix table,
// reservation cache, ranking or dimensions when validating an incumbent.
function check(input, out) {
  const { cols, rows, pitch, pad, pieces, blocked } = input;
  const freeKeys = new Map(pieces.map(p => [p.key, p]));
  const busy = new Set(blocked);
  let area = 0, rush = 0;
  for (const { key, x, y, cw, ch, rotated } of out.placements) {
    const piece = freeKeys.get(key);
    assert.ok(piece && freeKeys.delete(key));
    assert.equal(typeof rotated, 'boolean');
    assert.ok(!rotated || piece.rotate);
    const width = (rotated ? piece.h : piece.w) + 2 * pad;
    const height = (rotated ? piece.w : piece.h) + 2 * pad;
    assert.ok([x, y, cw, ch].every(Number.isInteger));
    assert.ok(x >= 0 && y >= 0 && x + cw <= cols && y + ch <= rows);
    assert.ok((cw - 1) * pitch < width && width <= cw * pitch);
    assert.ok((ch - 1) * pitch < height && height <= ch * pitch);
    for (let r = y; r < y + ch; r++) {
      for (let c = x; c < x + cw; c++) {
        assert.ok(!busy.has(r * cols + c));
        busy.add(r * cols + c);
      }
    }
    area += piece.w * piece.h;
    rush += Number(piece.rush);
  }
  assert.deepEqual(out.unplaced, [...freeKeys.keys()]);
  assert.equal(out.stats.rush, rush);
  assert.equal(out.stats.area, area);
  assert.ok(out.stats.evaluated >= 0 && out.stats.evaluated <= out.stats.budget);
  assert.deepEqual(JSON.parse(JSON.stringify(out)), out);
}

// A conventional largest-area, row-major first-fit baseline. One orientation
// wins each tie. It never moves a blank after committing the first valid cell.
function firstFit(input) {
  const { cols, rows, pitch, pad, blocked, pieces } = input;
  const busy = new Set(blocked);
  let count = 0;
  outer: for (const p of [...pieces].sort((a, b) => b.w * b.h - a.w * a.h)) {
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        for (const rotate of p.rotate ? [false, true] : [false]) {
          const w = Math.ceil(((rotate ? p.h : p.w) + pad * 2) / pitch);
          const h = Math.ceil(((rotate ? p.w : p.h) + pad * 2) / pitch);
          if (x + w > cols || y + h > rows) continue;
          const indices = [];
          for (let r = y; r < y + h; r++) {
            for (let c = x; c < x + w; c++) indices.push(r * cols + c);
          }
          if (indices.some(cell => busy.has(cell))) continue;
          indices.forEach(cell => busy.add(cell));
          count++;
          continue outer;
        }
      }
    }
  }
  return count;
}

test('beam search recovers a 600 × 500 mm order where largest-first misses a blank', () => {
  const blocked = [];
  for (const [x, y] of [[15, 20], [25, 10]]) {
    for (let r = y; r < y + 5; r++) {
      for (let c = x; c < x + 5; c++) blocked.push(r * 30 + c);
    }
  }
  const input = sheet([
    [290, 290, true], [190, 90, true], [190, 90, true], [290, 190], [190, 290]
  ], { cols: 30, rows: 25, pitch: 20, pad: 5, blocked });
  const out = plan(input);
  check(input, out);
  assert.equal(firstFit(input), 4);
  assert.equal(out.placements.length, 5);
  assert.equal(out.stats.area, 228500);
  assert.equal(out.stats.proof, 'all-fit');
  assert.ok(out.stats.passes > 2);
});

test('only permitted turns can use the vertical opening and padding rounds upward', () => {
  const input = sheet([[32, 13, true], [32, 13]], { pad: 3, blocked: [0, 1, 1] });
  const out = plan(input);
  check(input, out);
  assert.deepEqual(out.placements, [{ key: 'P0.1', x: 2, y: 0, cw: 2, ch: 4, rotated: true }]);
  assert.deepEqual(out.unplaced, ['P1.1']);
});

test('lexicographic preference is rush count, total count, then nominal area', () => {
  const rush = sheet([[40, 40, false, true], [20, 20], [20, 20], [20, 20], [20, 20]]);
  const regular = structuredClone(rush);
  regular.pieces[0].rush = false;
  const sameReservation = sheet([[38, 38], [39, 39]]);
  assert.deepEqual(plan(rush).placements.map(p => p.key), ['P0.1']);
  assert.equal(plan(regular).placements.length, 4);
  assert.deepEqual(plan(sameReservation).unplaced, ['P0.1']);
  assert.equal(plan(sameReservation).stats.area, 1521);
});

test('exhaustion midway through an anchor scan returns only a feasible prefix', () => {
  const input = sheet([[20, 20], [20, 20]], { blocked: [0] });
  const original = structuredClone(input);
  for (const budget of [0, 1, 2]) {
    const out = plan(input, { budget });
    check(input, out);
    assert.equal(out.stats.evaluated, budget);
    assert.equal(out.stats.exhausted, true);
    assert.equal(out.stats.proof, null);
    assert.equal(out.placements.length, budget < 2 ? 0 : 1);
  }
  assert.deepEqual(input, original);
});

test('small-domain enumeration can improve a beam tie and shares the anchor cap', () => {
  const input = sheet([
    [30, 30, false, true], [50, 10, true, true], [50, 30, true],
    [30, 10, true, true], [10, 50, true]
  ], { pitch: 20, pad: 5, blocked: [10] });
  const out = plan(input);
  check(input, out);
  assert.equal(out.stats.strategy, 'enumerate');
  assert.equal(out.stats.area, 3200);
  assert.equal(out.stats.rush, 3);
  const capped = plan(input, { budget: out.stats.evaluated - 1 });
  check(input, capped);
  assert.ok(capped.stats.exhausted);
  assert.equal(capped.stats.proof, null);
  assert.ok(capped.stats.area < out.stats.area);
});

test('unresolved large domains carry no proof even when beam passes finish', () => {
  const blocked = Array.from({ length: 1600 }, (_, i) => i).filter(i => i % 2);
  const input = sheet([[20, 20], [10, 10]], { cols: 40, rows: 40, blocked });
  const out = plan(input);
  check(input, out);
  assert.equal(out.stats.proof, null);
  assert.equal(out.stats.exhausted, false);
  assert.deepEqual(out.unplaced, ['P0.1']);
});

test('fully blocked and oversized blanks stay accounted for, with no phantom cuts', () => {
  const input = sheet([[100, 100], [10, 20]], { blocked: Array.from({ length: 16 }, (_, i) => i) });
  const out = plan(input);
  check(input, out);
  assert.deepEqual(out.placements, []);
  assert.deepEqual(out.unplaced, ['P0.1', 'P1.1']);
  assert.equal(out.stats.evaluated, 0);
});

test('malformed grids, duplicate keys and non-integer budgets fail before search', () => {
  const input = sheet([[10, 10]]);
  for (const patch of [
    { cols: 0 }, { rows: 41 }, { pitch: 0 }, { pad: -1 }, { pad: 11 },
    { blocked: [16] }, { blocked: [0.25] }, { pieces: [...input.pieces, ...input.pieces] },
    { pieces: [{ ...input.pieces[0], w: NaN }] }, { pieces: [{ ...input.pieces[0], rotate: 1 }] }
  ]) assert.throws(() => plan({ ...input, ...patch }));
  for (const budget of [-1, 0.1, Infinity, NaN]) assert.throws(() => plan(input, { budget }));
});

test('seeded grids up to 40 × 40 produce reproducible, disjoint partial or full plans', () => {
  const next = random(54891);
  for (let i = 0; i < 72; i++) {
    const cols = 4 + next(37), rows = 4 + next(37), pitch = 5 + next(36);
    const specs = Array.from({ length: i % 18 + 1 }, () => [
      1 + next(cols * pitch), 1 + next(rows * pitch), !!next(2), !next(4)
    ]);
    const blocked = Array.from({ length: next(32) }, () => next(cols * rows));
    const input = sheet(specs, { cols, rows, pitch, pad: next(11), blocked });
    const options = { budget: [1, 21, 400, 5000, 25000, 600000][i % 6] };
    const out = plan(input, options);
    check(input, out);
    assert.deepEqual(plan(input, options), out);
  }
});

// Independent exhaustive reference for exactly 16 cells. Each bit represents
// one occupied cell. Every allowed orientation, location and skip is visited.
function exhaustive4(input) {
  const slots = input.pieces.map(p => {
    const masks = new Set();
    for (const turn of p.rotate ? [false, true] : [false]) {
      const w = (turn ? p.h : p.w) / 10, h = (turn ? p.w : p.h) / 10;
      for (let y = 0; y + h <= 4; y++) {
        for (let x = 0; x + w <= 4; x++) {
          let bits = 0;
          for (let r = y; r < y + h; r++) bits |= ((1 << w) - 1) << (4 * r + x);
          masks.add(bits);
        }
      }
    }
    return [...masks];
  });
  // Area is at most 1,600 mm² and five copies are possible in these fixtures.
  const score = (rush, count, area) => 100000 * rush + 10000 * count + area;
  function visit(i, busy) {
    if (i === input.pieces.length) return 0;
    let best = visit(i + 1, busy);
    const p = input.pieces[i];
    for (const mask of slots[i]) {
      if (!(busy & mask)) {
        best = Math.max(best, score(+p.rush, 1, p.w * p.h) + visit(i + 1, busy | mask));
      }
    }
    return best;
  }
  return visit(0, input.blocked.reduce((mask, k) => mask | (1 << k), 0));
}

test('128 small seeded instances agree with an independent exhaustive objective', () => {
  const next = random(943028);
  for (let i = 0; i < 128; i++) {
    const blocked = Array.from({ length: next(4) }, () => next(16));
    const input = sheet(Array.from({ length: 5 }, () => {
      const w = 10 * (1 + next(4)), h = 10 * (1 + next(4)), rush = !next(3);
      return [w, h, !next(2), rush];
    }), { blocked });
    const out = plan(input);
    check(input, out);
    assert.ok(out.stats.proof);
    const score = 100000 * out.stats.rush + 10000 * out.placements.length + out.stats.area;
    assert.equal(score, exhaustive4(input), 'fixture ' + i);
  }
});
