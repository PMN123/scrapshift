/**
 * Acceptance gate for a single inspection snapshot. Trust the caller to supply
 * the original manifest and evidence, never the planner's derived geometry.
 * Only the fresh millimetre cuts returned here are suitable for export.
 */
export function audit(input, result) {
  const reject = error => ({ ok: false, errors: [error], cuts: [], area: 0 });
  const integer = (value, lo, hi) => Number.isInteger(value) && value >= lo && value <= hi;
  const record = (value, keys) => value !== null && typeof value === 'object'
    && !Array.isArray(value) && keys.every(key => Object.hasOwn(value, key));

  if (!record(input, ['width', 'height', 'pitch', 'pad', 'cols', 'rows', 'pieces', 'blocked', 'clear'])) {
    return reject('Missing sheet, inspection or order data.');
  }
  const { width, height, pitch, pad, cols, rows, pieces, blocked, clear } = input;
  if (!integer(width, 50, 3000) || !integer(height, 50, 3000)
      || !integer(pitch, 5, 100) || !integer(pad, 0, 10)
      || !integer(cols, 4, 40) || !integer(rows, 4, 40)
      || cols !== Math.floor(width / pitch) || rows !== Math.floor(height / pitch)) {
    return reject('Sheet dimensions, grid or padding are invalid.');
  }

  // Unseen cells start at zero. Absence from the damage list is never proof.
  const cellCount = cols * rows;
  if (!Array.isArray(blocked) || !Array.isArray(clear) || blocked.length + clear.length > cellCount) {
    return reject('Invalid inspection masks.');
  }
  const state = new Uint8Array(cellCount);
  const CLEAR = 1, BLOCKED = 2, RESERVED = 3;
  for (const [indices, flag] of [[blocked, BLOCKED], [clear, CLEAR]]) {
    for (const cell of indices) {
      if (!integer(cell, 0, cellCount - 1) || state[cell] !== 0) {
        return reject('Inspection cells must be in bounds, unique and disjoint.');
      }
      state[cell] = flag;
    }
  }

  if (!Array.isArray(pieces) || !integer(pieces.length, 1, 18)) {
    return reject('Expected between 1 and 18 requested pieces.');
  }
  const remaining = new Map();
  for (const piece of pieces) {
    if (!record(piece, ['key', 'id', 'w', 'h', 'rotate', 'rush'])) {
      return reject('Incomplete piece record.');
    }
    const { key, id, w, h, rotate, rush } = piece;
    if (typeof id !== 'string' || id.length > 16 || !/^[A-Za-z][A-Za-z0-9_-]{0,15}$/.test(id)
        || typeof key !== 'string' || key.length > 19 || !key.startsWith(id + '.')
        || !/^(?:[1-9]|1[0-8])$/.test(key.slice(id.length + 1)) || remaining.has(key)) {
      return reject('Invalid or duplicate piece identity.');
    }
    if (!integer(w, 1, 3000) || !integer(h, 1, 3000)
        || typeof rotate !== 'boolean' || typeof rush !== 'boolean') {
      return reject(`Invalid dimensions or options for ${key}.`);
    }
    remaining.set(key, piece);
  }

  if (!record(result, ['placements', 'unplaced']) || !Array.isArray(result.placements)
      || !Array.isArray(result.unplaced) || result.placements.length + result.unplaced.length !== pieces.length) {
    return reject('The plan must account for every requested piece.');
  }
  for (const key of result.unplaced) {
    if (typeof key !== 'string' || key.length > 19 || !remaining.delete(key)) {
      return reject('Unknown or repeated unplaced piece.');
    }
  }

  const cuts = [];
  let area = 0;
  for (const placement of result.placements) {
    if (!record(placement, ['key', 'x', 'y', 'cw', 'ch', 'rotated'])) {
      return reject('Incomplete placement record.');
    }
    const { key, x, y, cw, ch, rotated } = placement;
    if (typeof key !== 'string' || key.length > 19 || !remaining.has(key)) {
      return reject('Unknown or repeated placement.');
    }
    const piece = remaining.get(key);
    remaining.delete(key);
    if (typeof rotated !== 'boolean' || (rotated && !piece.rotate)) {
      return reject(`Invalid rotation for ${key}.`);
    }
    const w = rotated ? piece.h : piece.w;
    const h = rotated ? piece.w : piece.h;
    if (!integer(x, 0, cols - 1) || !integer(y, 0, rows - 1)
        || cw !== Math.ceil((w + 2 * pad) / pitch) || ch !== Math.ceil((h + 2 * pad) / pitch)
        || x + cw > cols || y + ch > rows) {
      return reject(`Invalid footprint or out-of-bounds placement for ${key}.`);
    }

    // Check the whole reservation, including padding and rounded-up slack.
    for (let row = y; row < y + ch; row++) {
      for (let col = x; col < x + cw; col++) {
        const cell = row * cols + col;
        if (state[cell] === RESERVED) return reject(`${key} overlaps another reservation at cell ${cell}.`);
        if (state[cell] === BLOCKED) return reject(`${key} touches blocked cell ${cell}.`);
        if (state[cell] !== CLEAR) return reject(`${key} lacks inspection at cell ${cell}.`);
        state[cell] = RESERVED;
      }
    }
    cuts.push({ key, id: piece.id, x: x * pitch + pad, y: y * pitch + pad, w, h, rotated, rush: piece.rush });
    area += w * h;
  }
  // Count equality plus deleting each identity exactly once proves completeness.
  return { ok: true, errors: [], cuts, area };
}
