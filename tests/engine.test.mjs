import test from 'node:test';
import assert from 'node:assert/strict';
import { settings, limits, stock, cells, orderBook, csvHeader, parseOrders, writeOrders, imageHeader, checkScale } from '../web/src/input.mjs';
import { scout, examine, failsInspection } from '../web/src/vision.mjs';
import { run, replayEvidence, verifyResult, policy } from '../web/src/engine.mjs';
import { samples, renderSample } from '../web/src/samples.mjs';
import { digest, receipt, replay, manifest, drawing } from '../web/src/release.mjs';

const order = { id:'Tile', w:5, h:5, qty:1, rotate:false, rush:true };
const config = { width:50, height:50, pad:0, orders:[order], manual:[] };
const sheet = settings(config);
const size = sheet.cols * sheet.rows;
const range = n => Array.from({length:n}, (_,i)=>i);
const white = () => new Uint8ClampedArray(sheet.pxWidth * sheet.pxHeight * 4).fill(255);
function mark(pixels, cell, x, y, value=0) {
  const col = cell % sheet.cols, row = Math.floor(cell / sheet.cols);
  pixels[4 * (x + col * limits.tilePx + sheet.pxWidth * (y + row * limits.tilePx))] = value;
}
function scratch(pixels, cell) {
  // A thin mark between the scout's sampled rows.
  for (let i=0; i<7; i++) mark(pixels, cell, i, 0);
}
function fixture(sample) {
  const {pxWidth,pxHeight} = settings(sample);
  const pixels = renderSample(sample.id, pxWidth, pxHeight);
  return { pixels, report:run(sample,pixels) };
}
function change(obj, mutate) {
  const copy=structuredClone(obj);
  mutate(copy);
  return copy;
}

test('orders round-trip as CSV and expand to uniquely keyed copies', () => {
  const rows = parseOrders('\uFEFF' + csvHeader.toUpperCase() + '\r\n Banner_1, 23, 44, 2, 1, 0\r\n');
  assert.deepEqual(rows, [{id:'Banner_1',w:23,h:44,qty:2,rotate:true,rush:false}]);
  assert.deepEqual(orderBook(rows).pieces.map(p=>p.key), ['Banner_1.1','Banner_1.2']);
  assert.deepEqual(parseOrders(writeOrders(rows)), rows);
  assert.deepEqual(cells([3,0,7],8), [0,3,7]);
  const { cols, rows:height, pitch } = stock(617,403,4);
  assert.deepEqual([cols,height,pitch], [30,20,20]);
});

test('untrusted order, grid and mark inputs fail before planning', () => {
  for (const line of ['','=XYZ,2,2,1,0,1','<X>,3,2,1,0,0','A,1.5,2,1,1,1','Q,2,3,0,0,1',
    'A,2,3,19,0,1','B,0,3,2,0,1','Q,2,3,1,1,2','X,1,2,1,0','Val,1,2,1,1,1,1',
    'A,2,3,1,1,1\na,2,3,1,1,1','A,2,3,10,1,1\nB,2,3,9,1,1']) {
    assert.throws(()=>parseOrders(csvHeader + '\n' + line));
  }
  assert.throws(()=>parseOrders('broken\nTile,2,2,1,0,1'), /header/);
  assert.throws(()=>parseOrders('x'.repeat(limits.csvBytes+1)), /8 KB/);
  for (const patch of [{manual:[-1]},{manual:[size]},{manual:[2,2]},{manual:[2.5]},
    {width:3000,height:50},{pad:11},{width:49},{orders:[{...order,rotate:1}]}]) {
    assert.throws(()=>settings({...config,...patch}));
  }
});

test('image preflight accepts still PNG/JPEG headers and rejects invalid scale and containers', () => {
  const png = new Uint8Array(45);
  const view = new DataView(png.buffer);
  [0x89504e47,0x0d0a1a0a,13,0x49484452,640,480].forEach((v,i)=>view.setUint32(4*i,v));
  assert.deepEqual(imageHeader(png),{type:'image/png',width:640,height:480});
  view.setUint32(37,0x6163544c);
  assert.throws(()=>imageHeader(png),/still/);
  view.setUint32(37,0x49444154);
  view.setUint32(16,12001);
  assert.throws(()=>imageHeader(png),/Resize/);
  const jpeg = new Uint8Array(28);
  jpeg.set([255,216,255,224,0,4,1,2,255,194,0,8,8,1,224,2,128,3]);
  assert.deepEqual(imageHeader(jpeg),{type:'image/jpeg',width:640,height:480});
  jpeg[5]=255;
  for (const bytes of [jpeg, new Uint8Array(23), new Uint8Array(42)]) assert.throws(()=>imageHeader(bytes));
  const base = stock(600,400,5);
  checkScale(600,400,base);
  checkScale(612,400,base);
  checkScale(588,400,base);
  assert.throws(()=>checkScale(613,400,base),/proportions/);
  assert.throws(()=>checkScale(600,430,base),/proportions/);
  assert.throws(()=>checkScale(150,100,base),/sharper/);
  assert.throws(()=>checkScale(30,20,base),/resolution/);
});

test('scout rejects transparency, inconsistent dimensions and widespread color changes', () => {
  const pixels = white();
  assert.throws(()=>scout(sheet,pixels.subarray(4)), /dimensions/);
  pixels[3]=254;
  assert.throws(()=>run(config,pixels), /transparency/);
  pixels[3]=255;
  for(let i=0;i<.4*pixels.length;i+=4) pixels[i]=0;
  assert.throws(()=>run(config,pixels), /uneven/);
});

test('fine inspection distinguishes a diagonal scratch, sparse noise and dense isolated hits', () => {
  const pixels=white();
  for (let i=0;i<7;i++) mark(pixels,0,i,i);
  for (let i=0;i<32;i++) {
    const x=(i%16)*2, y=Math.floor(i/16)*2;
    if(i<7) mark(pixels,1,x,y);
    mark(pixels,2,x,y);
  }
  for (let i=0;i<32;i++) for (let j=0;j<32;j++) mark(pixels,size-1,i,j);
  const model=scout(sheet,pixels);
  assert.deepEqual(model.coarse,[size-1]);
  for (const [cell,hits,largest,fail] of [[0,7,7,true],[1,7,1,false],[2,32,1,true],[3,0,0,false],[size-1,1024,1024,true]]) {
    const check=examine(sheet,pixels,model,cell);
    assert.deepEqual(check,{cell,hits,largest});
    assert.equal(failsInspection(check),fail);
  }
});

test('a veto adds a new exclusion, manual marks persist, and no cell is inspected twice', () => {
  const pixels=white(), cfg={...config,manual:[size-1]};
  const initial=run(cfg,pixels);
  const first=initial.rounds[0].observed[0].cell;
  scratch(pixels,first);
  const stages=[];
  const report=run(cfg,pixels,event=>stages.push(event.stage));
  assert.deepEqual(stages,['scan','plan','inspect','veto','plan','inspect','audit']);
  assert.deepEqual(report.evidence.blocked,[first,size-1].sort((a,b)=>a-b));
  assert.deepEqual(report.evidence.faults,[first]);
  assert.notDeepEqual(report.cuts,initial.cuts);
  assert.ok(verifyResult(cfg,pixels,report).ok);
  assert.throws(()=>verifyResult(cfg,pixels,initial));
  assert.throws(()=>verifyResult(config,pixels,report));
  assert.deepEqual(replayEvidence(report),report);
});

test('unseen fine marks exhaust targeted rounds and trigger a bounded sweep without a bad release', () => {
  const pixels=white();
  for (let cell=0;cell<size;cell++) scratch(pixels,cell);
  const report=run(config,pixels);
  assert.deepEqual(report.model.coarse,[]);
  assert.equal(report.rounds.length,policy.targetedRounds+1);
  assert.equal(report.rounds.at(-1).mode,'sweep');
  assert.deepEqual(report.rounds.at(-1).unplaced,['Tile.1']);
  assert.deepEqual(report.rounds.flatMap(r=>r.observed.map(o=>o.cell)).sort((a,b)=>a-b),range(size));
  assert.deepEqual(report.evidence.faults,range(size));
  assert.deepEqual(report.cuts,[]);
  assert.equal(report.area,0);
  assert.deepEqual(replayEvidence(report),report);
  assert.throws(()=>drawing(report),/no placed cuts/);
  assert.match(manifest(report),/Tile\.1,pending,,,5,5,,1,0,50,50/);
});

test('every bundled sample replays from pixels and evidence, including partial plans', async () => {
  let partial=false, reused=false;
  for(const sample of samples) {
    const {pixels,report}=fixture(sample);
    const packet=await receipt(sample.id,sample,pixels,report);
    const check=await replay(JSON.parse(JSON.stringify(packet)));
    assert.equal(check.pixelsReplayed,true);
    assert.equal(check.placed+check.pending,settings(sample).pieces.length);
    assert.equal(check.area,report.cuts.reduce((s,c)=>s+c.w*c.h,0));
    const seen=report.rounds.flatMap(r=>r.observed.map(o=>o.cell));
    assert.equal(new Set(seen).size,seen.length);
    partial ||= check.pending>0;
    reused ||= report.rounds.some(r=>r.reused>0);
  }
  assert.ok(partial && reused);
});

test('private receipts omit image data and distinguish evidence replay from raster replay', async () => {
  const pixels=white(), report=run(config,pixels);
  const packet=await receipt(null,config,pixels,report);
  assert.deepEqual(Object.keys(packet.source).sort(),['rasterSHA256','sample']);
  assert.equal(packet.source.rasterSHA256,await digest(pixels));
  assert.equal((await replay(packet)).pixelsReplayed,false);
  await assert.rejects(replay(change(packet,p=>p.report.area++)),/checksum/);
  const forged=change(packet,p=>p.report.cuts[0].x++);
  forged.sha256=await digest(JSON.stringify({source:forged.source,report:forged.report}));
  await assert.rejects(replay(forged), /disagrees/);
  const mislabeled=await receipt(samples[0].id,config,pixels,report);
  await assert.rejects(replay(mislabeled), /digest mismatch/);
});

test('corrupted, missing, duplicate and impossible observations cannot reproduce a plan', () => {
  const pixels=white(), report=run(config,pixels);
  for (const mutate of [
    r=>r.rounds[0].observed.pop(),
    r=>r.rounds[0].observed.push(r.rounds[0].observed[0]),
    r=>r.rounds[0].observed[0].largest=2,
    r=>r.rounds[0].observed[0].hits=1025,
    r=>r.rounds[0].placements[0].x++,
    r=>r.model.cutoff++,
    r=>r.evidence.clear.pop(),
    r=>r.area++,
    r=>r.schema='unknown'
  ]) {
    const tampered=change(report,mutate);
    assert.throws(()=>replayEvidence(tampered));
    assert.throws(()=>verifyResult(config,pixels,tampered));
  }
});

test('CSV and review SVG encode audited coordinates and preserve pending orders', () => {
  const cfg={...config,manual:[0],pad:1,orders:[order,{...order,id:'Oversize',w:80}]};
  const report=run(cfg,white());
  const [cut]=report.cuts;
  assert.equal(cut.key,'Tile.1');
  const csv=manifest(report).trim().split('\r\n');
  assert.equal(csv.length,3);
  assert.equal(csv[1],`Tile.1,placed,${cut.x},${cut.y},5,5,0,1,1,50,50`);
  assert.equal(csv[2],'Oversize.1,pending,,,80,5,,1,1,50,50');
  const svg=drawing(report);
  assert.match(svg,/width="50mm" height="50mm" viewBox="0 0 50 50"/);
  assert.ok(svg.includes(`<rect id="cut-Tile.1" x="${cut.x}" y="${cut.y}" width="5" height="5"/>`));
  assert.match(svg,/Pending: Oversize.1/);
  assert.doesNotMatch(svg,/cut-Oversize/);
  for (const generate of [manifest,drawing]) {
    assert.throws(()=>generate(change(report,r=>r.cuts[0].w++)), /Invalid export/);
    assert.throws(()=>generate(change(report,r=>r.evidence.clear=[])), /Invalid export/);
  }
});
