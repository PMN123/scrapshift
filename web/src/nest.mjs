// Anytime rectangular nesting. A top-left scan seeds a feasible incumbent.
// Bounded beams then vary piece order, keep several competing positions
// and can deliberately defer a piece.
// Only complete placements enter the incumbent, even on a mid-scan budget cut.

function nestItem(piece, pitch, pad, cols, rows) {
  const { key, w, h, rotate, rush } = piece;
  if (typeof key !== 'string' || !key || typeof rotate !== 'boolean' ||
      typeof rush !== 'boolean' || !Number.isSafeInteger(w) || w < 1 ||
      !Number.isSafeInteger(h) || h < 1 || !Number.isSafeInteger(w * h * 18)) {
    throw new TypeError('Each blank needs a key, positive integer sizes and boolean options.');
  }
  const cw = Math.ceil((w + 2 * pad) / pitch);
  const ch = Math.ceil((h + 2 * pad) / pitch);
  const shapes = [{ cw, ch, rotated: false }];
  if (rotate && cw !== ch) shapes.push({ cw: ch, ch: cw, rotated: true });
  return {
    key, rush, area: w * h, cells: cw * ch,
    shapes: shapes.filter(s => s.cw <= cols && s.ch <= rows)
  };
}

// Relax the geometry to free area. Cheapest reservations give an upper bound
// on rush count and then total count. Largest nominal areas bound the tie-break.
// The bounds rank partial paths and prune only strictly dominated outcomes.
function nestBound(items) {
  const groups = [true, false].map(rush => {
    const group = items.filter(p => p.rush === rush);
    const costs = group.map(p => p.cells).sort((a, b) => a - b);
    const areas = group.map(p => p.area).sort((a, b) => b - a);
    return { urgent: rush, costs, areas };
  });
  return state => {
    let free = state.free;
    let count = state.placements.length;
    let rush = state.rush;
    let area = state.area;
    for (const { urgent, costs, areas } of groups) {
      for (let i = 0; i < costs.length && free >= costs[i]; i++) {
        free -= costs[i];
        count++;
        area += areas[i];
        if (urgent) rush++;
      }
    }
    return { state, rush, count, area };
  };
}

function nestCompare(a, b) {
  return b.rush - a.rush || b.placements.length - a.placements.length ||
    b.area - a.area || a.bottom - b.bottom || a.right - b.right ||
    a.sumY - b.sumY || a.sumX - b.sumX;
}

function nestRank(a, b) {
  return b.rush - a.rush || b.count - a.count || b.area - a.area ||
    b.state.rush - a.state.rush || b.state.placements.length - a.state.placements.length ||
    b.state.area - a.state.area || a.state.cost - b.state.cost;
}

// A reusable summed-area table makes both collision and edge contact queries
// constant time. The 40 x 40 maximum keeps each prefix sum within Uint16.
function nestGrid(cols, rows, blocked) {
  const stride = cols + 1;
  const base = new Uint8Array(cols * rows);
  for (const i of blocked) {
    if (!Number.isInteger(i) || i < 0 || i >= base.length) {
      throw new RangeError('A blocked cell lies outside this sheet.');
    }
    base[i] = 1;
  }
  const cells = new Uint8Array(base.length);
  const table = new Uint16Array(stride * (rows + 1));
  function load(placements) {
    cells.set(base);
    for (const { x, y, cw, ch } of placements) {
      for (let r = y; r < y + ch; r++) {
        cells.fill(1, r * cols + x, r * cols + x + cw);
      }
    }
    for (let y = 0; y < rows; y++) {
      let sum = 0;
      for (let x = 0; x < cols; x++) {
        sum += cells[y * cols + x];
        const i = y * stride + x + 1;
        table[i + stride] = sum + table[i];
      }
    }
  }
  function occupied(x, y, right, bottom) {
    return table[bottom * stride + right] - table[y * stride + right] -
      table[bottom * stride + x] + table[y * stride + x];
  }
  function contact(x, y, right, bottom) {
    return (x === 0 ? bottom - y : occupied(x - 1, y, x, bottom)) +
      (y === 0 ? right - x : occupied(x, y - 1, right, y)) +
      (right === cols ? bottom - y : occupied(right, y, right + 1, bottom)) +
      (bottom === rows ? right - x : occupied(x, bottom, right, bottom + 1));
  }
  return { load, occupied, contact, free: base.reduce((n, cell) => n - cell, base.length) };
}

export function plan({ cols, rows, pitch, pad, pieces, blocked = [] }, { budget = 600000 } = {}) {
  if (![cols, rows].every(n => Number.isInteger(n) && n >= 1 && n <= 40) ||
      !Number.isSafeInteger(pitch) || pitch < 1 || !Number.isInteger(pad) || pad < 0 || pad > 10 ||
      !Number.isSafeInteger(budget) || budget < 0 || !Array.isArray(pieces) ||
      pieces.length > 18 || new Set(pieces.map(p => p.key)).size !== pieces.length) {
    throw new RangeError('Invalid nesting grid, budget or blank list.');
  }
  const grid = nestGrid(cols, rows, blocked);
  const items = pieces.map(p => nestItem(p, pitch, pad, cols, rows))
    .filter(p => p.shapes.length && p.cells <= grid.free);
  const initial = {
    placements: [], free: grid.free, rush: 0, area: 0, cost: 0,
    bottom: 0, right: 0, sumY: 0, sumX: 0
  };
  let best = initial;
  const stats = { evaluated: 0, budget, exhausted: false, passes: 0, states: 0, strategy: 'empty' };
  const bound = nestBound(items)(initial);
  const advantage = b => b.rush - best.rush || b.count - best.placements.length || b.area - best.area;
  const complete = () => advantage(bound) === 0;

  function place(state, item, { placement, cost }, strategy) {
    const { x, y, cw, ch } = placement;
    const child = {
      placements: [...state.placements, placement], free: state.free - item.cells,
      rush: state.rush + Number(item.rush), area: state.area + item.area,
      bottom: Math.max(state.bottom, y + ch), right: Math.max(state.right, x + cw),
      sumY: state.sumY + y, sumX: state.sumX + x, cost: state.cost + cost
    };
    if (nestCompare(child, best) < 0) {
      best = child;
      stats.strategy = strategy;
    }
    return child;
  }

  function atLimit() {
    if (stats.evaluated >= budget) stats.exhausted = true;
    return stats.exhausted;
  }

  function candidates(state, item, limit, weight) {
    const picks = [];
    if (item.cells > state.free) return picks;
    grid.load(state.placements);
    stats.states++;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        for (const { cw, ch, rotated } of item.shapes) {
          const right = x + cw;
          const bottom = y + ch;
          if (right > cols || bottom > rows) continue;
          if (atLimit()) return picks;
          stats.evaluated++;
          if (grid.occupied(x, y, right, bottom)) continue;
          if (limit === Infinity) {
            picks.push({ placement: { key: item.key, x, y, cw, ch, rotated }, cost: 0 });
            continue;
          }
          // Each beam favors snug borders or compact stock use. Greedy passes
          // return the very first legal anchor, unrotated at equal coordinates.
          const cost = 4 * Math.max(0, bottom - state.bottom) + Math.max(0, right - state.right) +
            2 * y + x - weight * grid.contact(x, y, right, bottom);
          if (picks.length === limit && cost >= picks[limit - 1].cost) continue;
          let i = picks.length;
          while (i && cost < picks[i - 1].cost) i--;
          picks.splice(i, 0, { placement: { key: item.key, x, y, cw, ch, rotated }, cost });
          if (picks.length > limit) picks.pop();
          if (limit === 1) return picks;
        }
      }
    }
    return picks;
  }

  function search(name, order, width, weight) {
    stats.passes++;
    let frontier = [initial];
    for (let i = 0; i < order.length; i++) {
      const item = order[i];
      const next = [];
      const estimate = nestBound(order.slice(i + 1));
      for (const state of frontier) {
        const picks = candidates(state, item, width === 1 ? 1 : 6, weight);
        if (width > 1 || !picks.length) next.push(estimate(state));
        for (const pick of picks) {
          const child = place(state, item, pick, name);
          if (complete()) return;
          next.push(estimate(child));
        }
        if (stats.exhausted) return;
      }
      frontier = [];
      const seen = new Set();
      for (const candidate of next.sort(nestRank)) {
        const { state } = candidate;
        if (advantage(candidate) < 0) break;
        // Identical reservations in a different order leave the same future.
        const key = state.placements.map(p => [p.x, p.y, p.cw, p.ch].join(',')).sort().join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        frontier.push(state);
        if (frontier.length === width) break;
      }
      if (!frontier.length) return;
    }
  }

  // A small placement domain allows a last exact attempt. Enumerate each
  // feasible orientation/anchor and a skip branch, pruning by the area
  // relaxation. Both domain building and search debit the same budget.
  // Any proof concerns the three job objectives, never the compactness tie.
  function enumerate() {
    stats.passes++;
    const order = [];
    for (const item of items) {
      const slots = candidates(initial, item, Infinity, 0);
      if (stats.exhausted) return false;
      if (slots.length) order.push({ ...item, slots });
    }
    order.sort((a, b) => Number(b.rush) - Number(a.rush) || a.slots.length - b.slots.length);
    const bounds = order.map((_, i) => nestBound(order.slice(i)));
    function visit(i, state) {
      if (i === order.length || advantage(bounds[i](state)) <= 0) return true;
      const item = order[i];
      stats.states++;
      if (item.cells <= state.free) {
        for (const slot of item.slots) {
          if (atLimit()) return false;
          stats.evaluated++;
          const { x, y, cw, ch } = slot.placement;
          if (state.placements.some(p => p.x < x + cw && x < p.x + p.cw &&
              p.y < y + ch && y < p.y + p.ch)) continue;
          const child = place(state, item, slot, 'enumerate');
          if (complete()) return true;
          if (!visit(i + 1, child)) return false;
          if (complete()) return true;
        }
      }
      return visit(i + 1, state);
    }
    return visit(0, initial);
  }

  const priority = (a, b) => Number(b.rush) - Number(a.rush);
  const large = [...items].sort((a, b) => priority(a, b) || b.cells - a.cells || b.area - a.area);
  const small = [...items].sort((a, b) => priority(a, b) || a.cells - b.cells || b.area - a.area);
  const rigid = [...items].sort((a, b) => priority(a, b) || a.shapes.length - b.shapes.length ||
    b.cells - a.cells || b.area - a.area);
  for (const pass of [
    ['large-first', large, 1, 0], ['small-first', small, 1, 0],
    ['edge-fit', large, 8, 4], ['compact', rigid, 14, 1],
    ['fill-gaps', small, 18, 6], ['wide', large, 36, 2]
  ]) {
    if (complete() || stats.exhausted) break;
    search(...pass);
  }
  const domain = items.reduce((total, item) => item.shapes.reduce((n, { cw, ch }) =>
    n + (cols + 1 - cw) * (rows + 1 - ch), total), 0);
  const exact = !complete() && !stats.exhausted && domain <= 1024 && enumerate();
  const proof = best.placements.length === pieces.length ? 'all-fit' :
    complete() ? 'area-bound' : exact ? 'enumerated' : null;
  const placed = new Set(best.placements.map(p => p.key));
  return {
    placements: best.placements, unplaced: pieces.map(p => p.key).filter(k => !placed.has(k)),
    stats: { ...stats, rush: best.rush, area: best.area, proof }
  };
}
