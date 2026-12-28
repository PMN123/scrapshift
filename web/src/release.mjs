import { settings } from './input.mjs';
import { samples, renderSample } from './samples.mjs';
import { verifyResult, run, replayEvidence } from './engine.mjs';
import { audit } from './audit.mjs';

export async function digest(value) {
  if (!globalThis.crypto?.subtle) throw new Error('Receipt hashing requires a local file, localhost or HTTPS.');
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  const data = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(data,b => b.toString(16).padStart(2,'0')).join('');
}

export async function receipt(sample, config, pixels, report) {
  verifyResult(config,pixels,report);
  const source = {sample, rasterSHA256: await digest(pixels)};
  const body = {source, report};
  return {...body, sha256:await digest(JSON.stringify(body))};
}

export async function replay(packet) {
  const {source, report, sha256}=packet || {};
  if (!source || !/^[a-f0-9]{64}$/.test(source.rasterSHA256) ||
      (source.sample!==null && !samples.some(s=>s.id===source.sample)) ||
      sha256!==await digest(JSON.stringify({source,report}))) {
    throw new Error('The receipt is incomplete or its checksum disagrees.');
  }
  replayEvidence(report);
  if (source.sample!==null) {
    const sheet=settings(report.config);
    const pixels=renderSample(source.sample,sheet.pxWidth,sheet.pxHeight);
    if (await digest(pixels)!==source.rasterSHA256) throw new Error('Sample digest mismatch.');
    const fromRaster=run(report.config,pixels);
    if (JSON.stringify(fromRaster)!==JSON.stringify(report)) throw new Error('The sample does not reproduce these decisions.');
  }
  return {pixelsReplayed:source.sample!==null, placed:report.cuts.length,
    pending:report.rounds.at(-1).unplaced.length, area:report.area, rounds:report.rounds.length};
}

// Recompute millimetre geometry before serialization. Uploaded strings
// cannot supply markup, formula prefixes, dimensions or cut coordinates.
function releaseData(report) {
  const sheet=settings(report.config), last=report.rounds.at(-1);
  const result=audit({...sheet,...report.evidence},last);
  if (!result.ok || result.area!==report.area || JSON.stringify(result.cuts)!==JSON.stringify(report.cuts)) {
    throw new Error('Invalid export. Please run the planner again.');
  }
  return {sheet, cuts:result.cuts, pending:last.unplaced};
}

export function manifest(report) {
  const {sheet,cuts,pending}=releaseData(report);
  const rows = ['piece,status,x_mm,y_mm,width_mm,height_mm,rotated_90,rush,allowance_mm,stock_w_mm,stock_h_mm'];
  for (const part of sheet.pieces) {
    const cut=cuts.find(c=>c.key===part.key);
    const line=[part.key, pending.includes(part.key)?'pending':'placed',cut?.x??'',cut?.y??'',
      cut?.w??part.w,cut?.h??part.h,cut ? +cut.rotated : '',+part.rush,sheet.pad,sheet.width,sheet.height];
    rows.push(line.join(','));
  }
  return rows.join('\r\n')+'\r\n';
}

export function drawing(report) {
  const {sheet,cuts,pending}=releaseData(report);
  if (!cuts.length) throw new Error('There are no placed cuts to draw.');
  const {width:W,height:H,pitch,cols,manual}=sheet;
  const line=Math.max(.08,Math.min(W,H)/950);
  const f = n=>+n.toFixed(3);
  const damages=report.evidence.blocked.map(i=>
    `<rect x="${(i%cols)*pitch}" y="${Math.floor(i/cols)*pitch}" width="${pitch}" height="${pitch}" fill="${manual.includes(i)?'#c5cee6':'#f6bc9b'}"/>`);
  const boxes=[], labels=[];
  for (const {x,y,w,h,key,rotated} of cuts) {
    boxes.push(`<rect id="cut-${key}" x="${x}" y="${y}" width="${w}" height="${h}"/>`);
    const title=key+(rotated?' ↻':''), dims=w+' × '+h+' mm';
    const font=f(Math.min(Math.min(W,H)*.028,h/4,w/(Math.max(title.length,dims.length)*.72)));
    labels.push(`<g transform="translate(${x+w/2} ${y+h/2})" font-size="${font}"><text y="${f(-font*.2)}" font-weight="bold">${title}</text><text y="${f(font*1.2)}" font-size="${f(font*.8)}">${dims}</text></g>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="title notes">
<title id="title">Scrapshift review drawing • ${W} × ${H} mm • ${cuts.length} placed</title>
<desc id="notes">Verify actual stock and measurements before cutting. Not machine instructions. Upper-left origin. Orange indicates scan exclusions. Blue-gray indicates manual exclusions. Unshaded space may be uninspected. Pending: ${pending.join(', ')||'none'}.</desc>
<g id="reference" fill="white"><rect width="${W}" height="${H}"/>${damages.join('')}<rect x="0" y="0" width="${W}" height="${H}" fill="none" stroke="#526264" stroke-width="${f(line*2)}" stroke-dasharray="${f(line*6)} ${f(line*4)}"/></g>
<g id="blanks" stroke="#132823" fill="none" stroke-width="${f(line)}">${boxes.join('\n')}</g>
<g id="labels" font-family="sans-serif" fill="#132823" text-anchor="middle">${labels.join('\n')}</g>
</svg>`;
}
