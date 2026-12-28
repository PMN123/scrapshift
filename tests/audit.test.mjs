import test from 'node:test';
import assert from 'node:assert/strict';
import { audit } from '../web/src/audit.mjs';

const range = n => Array.from({ length: n }, (_, i) => i);
function example() {
  const input = {
    width: 127, height: 96, cols: 12, rows: 9, pitch: 10, pad: 2,
    pieces: [
      { key: 'A_2.1', id: 'A_2', w: 26, h: 16, rotate: false, rush: true },
      { key: 'Tag-2.1', id: 'Tag-2', w: 7, h: 24, rotate: true, rush: false },
      { key: 'Tag-2.2', id: 'Tag-2', w: 7, h: 24, rotate: true, rush: false },
    ],
    blocked: [8],
    clear: range(108).filter(i => i !== 8 && i !== 40),
  };
  const plan = {
    placements: [
      { key: 'A_2.1', x: 0, y: 0, cw: 3, ch: 2, rotated: false },
      { key: 'Tag-2.1', x: 9, y: 7, cw: 3, ch: 2, rotated: true },
    ],
    unplaced: ['Tag-2.2'],
  };
  return { input, plan };
}

function rejected(input, plan) {
  const result = audit(input, plan);
  assert.equal(result.ok, false);
  assert.deepEqual(result.cuts, []);
  assert.equal(result.area, 0);
  assert.ok(result.errors.length && result.errors.every(e => typeof e === 'string' && e.length));
  return result.errors.join(' ');
}

test('audit derives millimetres and area from source records, ignoring supplied outputs', () => {
  const { input, plan } = example();
  plan.placements[0].w = 999;
  plan.placements[0].rush = false;
  plan.cuts = [{ key: 'forged.1' }];
  plan.area = 1;
  const copy = structuredClone({ input, plan });
  assert.deepEqual(audit(input, plan), {
    ok: true, errors: [], area: 584,
    cuts: [
      { key: 'A_2.1', id: 'A_2', x: 2, y: 2, w: 26, h: 16, rotated: false, rush: true },
      { key: 'Tag-2.1', id: 'Tag-2', x: 92, y: 72, w: 24, h: 7, rotated: true, rush: false },
    ],
  });
  assert.deepEqual({ input, plan }, copy);
  assert.deepEqual(audit(input, { placements: [], unplaced: input.pieces.map(p => p.key) }),
    { ok: true, errors: [], area: 0, cuts: [] });
});

test('audit fails closed on malformed, fractional, nonfinite or excessive fields', () => {
  const { input, plan } = example();
  for (const bad of [null, [], undefined, true, 2, {}, 'x']) {
    rejected(bad, plan);
    rejected(input, bad);
    rejected({ ...input, pieces: bad }, plan);
    rejected({ ...input, pieces: [bad, ...input.pieces.slice(1)] }, plan);
    rejected(input, { placements: [bad, plan.placements[1]], unplaced: plan.unplaced });
  }
  for (const field of ['width', 'height', 'pitch', 'rows', 'cols', 'pad']) {
    for (const bad of [-1, 4.25, NaN, Infinity, '10', null, undefined, 10000]) {
      rejected({ ...input, [field]: bad }, plan);
    }
  }
  for (const [field, bad] of [['width', 49], ['height', 3001], ['pitch', 4], ['pad', 11],
    ['rows', 10], ['cols', 11], ['clear', {}], ['blocked', null], ['pieces', Array(19)],
    ['clear', Array(0xFFFFFFFF)], ['blocked', Array(0xFFFFFFFF)]]) {
    rejected({ ...input, [field]: bad }, plan);
  }
  for (const [field, bad] of [['w', 0], ['h', 3001], ['w', 26.5], ['rotate', 0], ['rush', 'true']]) {
    const { input, plan } = example();
    input.pieces[0][field] = bad;
    rejected(input, plan);
  }
  rejected(input, { placements: Array(0xFFFFFFFF), unplaced: [] });
});

test('audit enforces identity and exact accounting even on entirely deferred orders', () => {
  const { input, plan } = example();
  for (const [id, key] of [['A', 'B.1'], ['A', 'A.0'], ['A', 'A.01'], ['A', 'A.19'],
    ['A', 'A.1.1'], ['A', 'A.2\n'], ['Wall ', 'Wall .1'], ['X'.repeat(17), 'X'.repeat(17) + '.1'],
    ['2win', '2win.1'], ['=X', '=X.1'], ['<svg>', '<svg>.1'], ['A', ['A.1']], ['A', null]]) {
    const pieces = [{ ...input.pieces[0], id, key }];
    rejected({ ...input, pieces }, { placements: [], unplaced: [key] });
  }
  const duplicate = [...input.pieces.slice(0, 2), input.pieces[1]];
  rejected({ ...input, pieces: duplicate }, plan);
  rejected(input, { ...plan, unplaced: [] });
  rejected(input, { ...plan, unplaced: ['Tag-2.1'] });
  rejected(input, { ...plan, unplaced: ['Unknown.1'] });
  rejected(input, { ...plan, unplaced: ['Tag-2.2', 'Tag-2.2'] });
  rejected(input, { placements: [], unplaced: ['Tag-2.1', 'Tag-2.1', 'Tag-2.2'] });
  plan.placements[1].key = plan.placements[0].key;
  rejected(input, plan);
  const pieces = range(18).map(i => ({ ...input.pieces[0], id: 'constructor', key: 'constructor.' + (i + 1) }));
  assert.equal(audit({ ...input, pieces }, { placements: [], unplaced: pieces.map(p => p.key) }).ok, true);
});

test('audit rejects inconsistent cell masks, unseen cells, damage and reservation overlap', () => {
  const { input, plan } = example();
  for (const blocked of [[8, 8], [4], [-1], [108], [40.5], ['8'], [null]]) {
    rejected({ ...input, blocked }, plan);
  }
  rejected({ ...input, clear: [...input.clear, 0] }, plan);
  const clear = input.clear.filter(i => i !== 107);
  assert.match(rejected({ ...input, clear }, plan), /inspection/);
  assert.match(rejected({ ...input, clear, blocked: [8, 107] }, plan), /blocked/);
  Object.assign(plan.placements[1], { x: 2, y: 1 });
  assert.match(rejected(input, plan), /overlaps/);
  // The actual rectangles can miss each other while reserved cells collide.
  const slack = { ...input, pad: 10, pitch: 5, width: 60, height: 50, cols: 12, rows: 10,
    pieces: input.pieces.slice(0, 2).map(p => ({ ...p, w: 1, h: 1 })), clear: range(120), blocked: [] };
  const boxes = plan.placements.map((p, i) => ({ ...p, cw: 5, ch: 5, x: i * 4, y: i * 4 }));
  assert.match(rejected(slack, { placements: boxes, unplaced: [] }), /overlaps/);
});

test('audit refuses forbidden rotation, forged extents, row wrapping and residual sheet edges', () => {
  for (const patch of [{ x: -1 }, { y: -1 }, { x: 1.5 }, { y: NaN }, { x: '0' }, { cw: '3' },
    { cw: 2 }, { ch: 3 }, { x: 10 }, { y: 8 }, { rotated: 0 }, { rotated: true, cw: 2, ch: 3 }]) {
    const { input, plan } = example();
    Object.assign(plan.placements[0], patch);
    rejected(input, plan);
  }
  const { input, plan } = example();
  input.pieces[1].w = 2;
  input.pieces[1].h = 21;
  // A 21 mm cut at x=102 fits the 127 mm material but needs a full 13th grid column.
  Object.assign(plan.placements[1], { x: 10, y: 8, cw: 3, ch: 1 });
  rejected(input, plan);
});

test('audit accepts exact boundaries with no margin and the maximum supported grid', () => {
  for (const [width, height, pitch] of [[50, 50, 5], [3000, 3000, 100], [2000, 2000, 50], [60, 60, 15]]) {
    const cols = width / pitch, rows = height / pitch;
    const id = 'ABCDEFGHIJKLMNOP', key = id + '.18';
    const pieces = [{ key, id, w: width, h: height, rotate: false, rush: false }];
    const input = { width, height, pitch, cols, rows, pad: 0, pieces, blocked: [], clear: range(cols * rows) };
    const plan = { placements: [{ key, x: 0, y: 0, cw: cols, ch: rows, rotated: false }], unplaced: [] };
    const result = audit(input, plan);
    assert.equal(result.area, width * height);
    assert.equal(result.ok, true);
    input.clear.pop();
    rejected(input, plan);
  }
});

test('audit agrees with a seeded physical rectangle oracle over 1,000 layouts', () => {
  let seed = 271226;
  function pick(n) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(n * seed / 2 ** 32);
  }
  let accepted = 0;
  for (let trial = 0; trial < 1000; trial++) {
    const cols = 4 + pick(37), rows = 4 + pick(37), pitch = 13 + pick(55), pad = pick(11);
    const width = cols * pitch + pick(pitch), height = rows * pitch + pick(pitch);
    const pieces = [], placements = [], unplaced = [], blocked = [], clear = [], forbidden = [];
    const envelopes = [], cuts = [];
    let ok = true;
    const count = 1 + pick(18);
    for (let i = 0; i < count; i++) {
      const id = 'P' + i, key = id + '.1', rush = !!pick(2), rotate = !!pick(2), rotated = rotate && !!pick(2);
      const w = 1 + pick(3 * pitch), h = 1 + pick(3 * pitch);
      pieces.push({ key, id, rush, rotate, w: rotated ? h : w, h: rotated ? w : h });
      if (pick(4) === 0) {
        unplaced.push(key);
        continue;
      }
      const x = pick(cols), y = pick(rows);
      const cw = Math.floor((w + 2 * pad + pitch - 1) / pitch);
      const ch = Math.floor((h + 2 * pad + pitch - 1) / pitch);
      placements.push({ key, x, y, cw, ch, rotated });
      const left = x * pitch, top = y * pitch, right = left + cw * pitch, bottom = top + ch * pitch;
      if (right > width || bottom > height) ok = false;
      envelopes.push({ left, top, right, bottom });
      cuts.push({ key, id, x: left + pad, y: top + pad, w, h, rush, rotated });
    }
    for (let i = 0; i < cols * rows; i++) {
      const state = pick(150);
      if (state >= 2) clear.push(i);
      else {
        if (state === 1) blocked.push(i);
        const left = i % cols * pitch, top = Math.floor(i / cols) * pitch;
        forbidden.push({ left, top, right: left + pitch, bottom: top + pitch });
      }
    }
    for (const a of envelopes) {
      if (forbidden.some(b => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)) ok = false;
      forbidden.push(a);
    }
    const result = audit({ width, height, cols, rows, pitch, pad, pieces, blocked, clear }, { placements, unplaced });
    assert.equal(result.ok, ok, 'differential trial ' + trial);
    assert.deepEqual(result.cuts, ok ? cuts : []);
    assert.equal(result.area, ok ? cuts.reduce((sum, cut) => sum + cut.w * cut.h, 0) : 0);
    accepted += Number(ok);
  }
  assert.ok(accepted > 100 && accepted < 900, 'exercise both acceptance and rejection');
});
