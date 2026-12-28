// The same contract is used by the UI, worker and replay tool.
export const limits = Object.freeze({
  pieces: 18, maxEdge: 3000, maxGrid: 40, tilePx: 32,
  csvBytes: 8192, fileBytes: 12 * 1024 * 1024, pixels: 24000000
});
export const csvHeader = 'id,width_mm,height_mm,qty,rotate,rush';

function integer(n, min, max, label) {
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(`${label} must be a whole number from ${min} to ${max}.`);
  }
  return n;
}

export function stock(width, height, pad) {
  integer(width, 50, limits.maxEdge, 'Sheet width');
  integer(height, 50, limits.maxEdge, 'Sheet height');
  integer(pad, 0, 10, 'Edge allowance');
  // Leave incomplete right and bottom tiles out of the search domain.
  const pitch = [5, 10, 20, 25, 40, 50, 75, 100]
    .find(p => Math.max(width, height) <= p * limits.maxGrid);
  const cols = Math.floor(width / pitch), rows = Math.floor(height / pitch);
  if (Math.min(cols, rows) < 4) {
    throw new Error('Use a wider remnant. Both sides must span at least four grid cells.');
  }
  const pxWidth = Math.ceil(width * limits.tilePx / pitch);
  const pxHeight = Math.ceil(height * limits.tilePx / pitch);
  return {width, height, pad, pitch, cols, rows, pxWidth, pxHeight};
}

export function orderBook(orders) {
  if (!Array.isArray(orders) || !orders.length || orders.length > limits.pieces) {
    throw new Error(`Enter between 1 and ${limits.pieces} cut lines.`);
  }
  const ids = new Set(), pieces = [];
  const clean = orders.map((order, i) => {
    const {id, w, h, qty, rotate, rush} = order || {};
    const label = 'Line ' + (i + 1);
    if (typeof id !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,15}$/.test(id)) {
      throw new Error(label + ' needs a short ID. Start with a letter, then use up to 15 letters, digits, dashes or underscores.');
    }
    if (ids.has(id.toLowerCase())) throw new Error('Use a unique ID for ' + id + '.');
    ids.add(id.toLowerCase());
    integer(w, 1, limits.maxEdge, id + ' width');
    integer(h, 1, limits.maxEdge, id + ' height');
    integer(qty, 1, limits.pieces, id + ' quantity');
    if (typeof rotate !== 'boolean' || typeof rush !== 'boolean') {
      throw new Error('Specify rotate and rush for ' + id + '.');
    }
    if (pieces.length + qty > limits.pieces) {
      throw new Error(`Plan up to ${limits.pieces} individual pieces at a time. Reduce a quantity or split this order.`);
    }
    for (let n = 1; n <= qty; n++) pieces.push({key: id + '.' + n, id, w, h, rotate, rush});
    return {id, w, h, qty, rotate, rush};
  });
  return {orders: clean, pieces};
}

export function cells(values, size) {
  if (!Array.isArray(values) || values.length > size || new Set(values).size !== values.length) {
    throw new Error('Invalid or duplicate cell marks.');
  }
  return values.map(v => integer(v, 0, size - 1, 'Cell number')).sort((a, b) => a - b);
}

export function settings(config) {
  if (!config || typeof config !== 'object') throw new Error('Missing sheet and orders.');
  const sheet = stock(config.width, config.height, config.pad);
  const manual = cells(config.manual ?? [], sheet.cols * sheet.rows);
  return {...sheet, ...orderBook(config.orders), manual};
}

export function parseOrders(text) {
  if (typeof text !== 'string' || text.length > limits.csvBytes) throw new Error('Use a CSV under 8 KB.');
  const lines = text.trim().replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  if (lines.shift()?.trim().toLowerCase() !== csvHeader) {
    throw new Error('Use the CSV header ' + csvHeader + '.');
  }
  const rows = lines.map((line, i) => {
    const fields = line.split(',').map(v => v.trim());
    if (fields.length !== 6 || !fields.slice(1,4).every(v => /^\d{1,4}$/.test(v)) ||
        !fields.slice(4).every(v => /^[01]$/.test(v))) {
      throw new Error(`CSV row ${i + 2} needs an ID, three integers and two flags (0 or 1).`);
    }
    const [id, w, h, qty, rotate, rush] = fields;
    return {id, w: +w, h: +h, qty: +qty, rotate: rotate === '1', rush: rush === '1'};
  });
  return orderBook(rows).orders;
}

export function writeOrders(orders) {
  return [csvHeader, ...orderBook(orders).orders.map(o =>
    [o.id, o.w, o.h, o.qty, +o.rotate, +o.rush].join(','))].join('\r\n') + '\r\n';
}

// Preflight container dimensions before asking the browser to decompress a file.
// The platform decoder remains authoritative. No SVG, animated PNG or external references.
export function imageHeader(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 24 || bytes.length > limits.fileBytes) {
    throw new Error('Choose a valid JPG or PNG under 12 MB.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0, height = 0, type;
  if (view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a &&
      view.getUint32(8) === 13 && view.getUint32(12) === 0x49484452) {
    width = view.getUint32(16);
    height = view.getUint32(20);
    type = 'image/png';
    for (let i = 8; i + 12 <= bytes.length;) {
      const tag = view.getUint32(i + 4);
      if (tag === 0x6163544c) throw new Error('Use a still PNG or JPEG.');
      if (tag === 0x49444154) break;
      i += view.getUint32(i) + 12;
    }
  } else if (view.getUint16(0) === 0xffd8) {
    type = 'image/jpeg';
    let i = 2;
    while (i + 8 < bytes.length && bytes[i] === 255) {
      while (i < bytes.length && bytes[i] === 255) i++;
      if (i + 7 >= bytes.length) break;
      const marker = bytes[i++], length = view.getUint16(i);
      if (length < 2 || i + length > bytes.length || marker === 0xda || marker === 0xd9) break;
      if ((marker === 0xc0 || marker === 0xc1 || marker === 0xc2) && length >= 8) {
        height = view.getUint16(i + 3);
        width = view.getUint16(i + 5);
        break;
      }
      i += length;
    }
  }
  if (!width || !height) throw new Error('Choose a still RGB JPEG or PNG, cropped to the sheet.');
  if (width * height > limits.pixels || Math.max(width, height) > 12000) {
    throw new Error('Resize the image to at most 24 megapixels and 12,000 pixels per side.');
  }
  if (Math.min(width, height) < 96) throw new Error('Use an image with at least 96 pixels per side.');
  return {width, height, type};
}

export function checkScale(width, height, sheet) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 96 || height < 96 ||
      width * height > limits.pixels) throw new Error('Check the resolution of your photo.');
  if (Math.abs(width * sheet.height - height * sheet.width) * 50 > height * sheet.width) {
    throw new Error('Photo proportions do not match the sheet. Crop to its edges or correct the dimensions (2% tolerance).');
  }
  if (Math.min(width / sheet.cols, height / sheet.rows) < 8) {
    throw new Error('Use a sharper photo with at least 8 pixels per grid cell.');
  }
}
