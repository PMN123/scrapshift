import { limits } from './input.mjs';

// Two resolutions are deliberate. The scout is cheap and finds broad tears.
// The verifier examines connected details only under proposed footprints.
const side = limits.tilePx, area = side * side;
const coarseSamples = 64, coarseMinimum = 12;
const minGroup = 7, minHits = 32;

function median(hist, n) {
  let count = 0;
  for (let i=0; i<hist.length; i++) {
    count += hist[i];
    if (count * 2 >= n) return i;
  }
  return 0;
}

function offset(sheet, cell) {
  return ((cell % sheet.cols) * side + Math.floor(cell / sheet.cols) * sheet.pxWidth * side) * 4;
}

function residual(rgba, i, rgb) {
  return Math.max(Math.abs(rgba[i]-rgb[0]), Math.abs(rgba[i+1]-rgb[1]), Math.abs(rgba[i+2]-rgb[2]));
}

export function scout(sheet, pixels) {
  if (!(pixels instanceof Uint8ClampedArray) || pixels.length !== sheet.pxWidth * sheet.pxHeight * 4) {
    throw new Error('This scan has the wrong dimensions. Choose it again.');
  }
  for (let i=3; i<pixels.length; i+=4) {
    if (pixels[i] !== 255) throw new Error('Choose a photo without transparency.');
  }
  const count = sheet.cols*sheet.rows, total = count*coarseSamples;
  const channels = Array.from({length:3},() => new Uint32Array(256));
  const points = new Uint32Array(total);
  let k=0;
  for (let cell=0;cell<count;cell++) {
    const start = offset(sheet,cell);
    for (let y=2; y<side; y+=4) {
      for (let x=2; x<side; x+=4) {
        const i = start + 4*(x+y*sheet.pxWidth);
        points[k++]=i;
        for (let c=0;c<3;c++) channels[c][pixels[i+c]]++;
      }
    }
  }
  const background = channels.map(hist => median(hist,total));
  const distances = new Uint32Array(256);
  for (const i of points) distances[residual(pixels,i,background)]++;
  const dispersion = median(distances,total);
  const cutoff = Math.max(28, 4*dispersion + 6);
  const coarse = [];
  let anomalous = 0;
  for (let cell=0;cell<count;cell++) {
    let hits=0;
    for (let j=0; j<coarseSamples; j++) {
      if (residual(pixels,points[cell*coarseSamples+j],background) >= cutoff) hits++;
    }
    if (hits >= coarseMinimum) coarse.push(cell);
    anomalous += hits;
  }
  if (dispersion > 16 || anomalous > .35 * total) {
    throw new Error('The scan is too uneven for this model. Use plain, single-color vinyl with flat lighting and no surrounding table.');
  }
  return {background, dispersion, cutoff, coarse, coarseSamples, coarseMinimum, minGroup, minHits};
}

// 8-connected flood fill. A connected line has stronger evidence than
// scattered sensor noise of equal area. The decision is a rule, not a probability.
export function examine(sheet, pixels, model, cell) {
  const start=offset(sheet,cell), span=side+2;
  const mask = new Uint8Array(span*span);
  let hits=0;
  for (let y=0; y<side; y++) {
    let i = start + y*sheet.pxWidth*4;
    for (let x=0;x<side; x++,i+=4) {
      if (residual(pixels,i,model.background) >= model.cutoff) {
        mask[(y+1)*span+x+1]=1;
        hits++;
      }
    }
  }
  let largest=0;
  if (hits) {
    const stack=new Uint16Array(area);
    const offsets=[-span-1,-span,1-span,-1,1,span-1,span,span+1];
    for (let i=span+1;i<mask.length-span;i++) {
      if (!mask[i]) continue;
      mask[i]=0;
      stack[0]=i;
      let tail=1;
      for (let j=0;j<tail;j++) {
        const pos=stack[j];
        for (const d of offsets) {
          const next=pos+d;
          if (mask[next]) {
            mask[next]=0;
            stack[tail++]=next;
          }
        }
      }
      largest=Math.max(largest,tail);
    }
  }
  return {cell, hits, largest};
}

export function failsInspection(check) {
  return check.hits >= minHits || check.largest >= minGroup;
}
