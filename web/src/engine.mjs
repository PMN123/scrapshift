import { settings, cells } from './input.mjs';
import { scout, examine, failsInspection } from './vision.mjs';
import { plan } from './nest.mjs';
import { audit } from './audit.mjs';

export const schema = 'scrapshift/1';
export const policy = Object.freeze({targetedRounds: 3, anchorsPerPlan: 600000});

function ascending(values) {
  return [...values].sort((a,b) => a-b);
}

function footprint(placement, cols) {
  const {x,y,cw,ch} = placement;
  const result = [];
  for (let row=y; row<y+ch; row++) {
    for (let col=x; col<x+cw; col++) result.push(row*cols+col);
  }
  return result;
}

function decide(sheet, model, read, notify) {
  const {width, height, pad, orders, manual, cols, rows} = sheet;
  const config = {width, height, pad, orders, manual};
  const total = cols*rows;
  const blocked = new Set([...cells(model.coarse,total), ...manual]);
  const clear = new Set(), faults = new Set(), rounds = [];
  function inspect(request, observed) {
    for (const cell of request) {
      if (blocked.has(cell) || clear.has(cell)) continue;
      const reading = read(cell);
      if (reading?.cell !== cell || !Number.isInteger(reading.hits) || reading.hits < 0 ||
          reading.hits > 1024 || !Number.isInteger(reading.largest) || reading.largest < 0 ||
          reading.largest > reading.hits || (!!reading.hits !== !!reading.largest)) {
        throw new Error('Inspection tool returned missing or invalid evidence. No layout released.');
      }
      observed.push({cell, hits:reading.hits, largest:reading.largest});
      if (failsInspection(reading)) {
        blocked.add(cell);
        faults.add(cell);
      } else clear.add(cell);
    }
  }

  // Every veto adds at least one new exclusion. Limit repeat planning by
  // switching once to a complete survey if three targeted proposals fail.
  for (let i=0; i<=policy.targetedRounds; i++) {
    const sweep = i===policy.targetedRounds;
    const observed=[];
    const previous = new Set(clear);
    if (sweep) {
      notify({stage:'sweep', number:i+1});
      inspect(Array.from({length:total}, (_,k) => k), observed);
    }
    notify({stage:'plan', number:i+1, blocked:blocked.size});
    const proposed = plan({...sheet, blocked:ascending(blocked)}, {budget:policy.anchorsPerPlan});
    const footprints = proposed.placements.map(p => ({key:p.key, cells:footprint(p,cols)}));
    const request = footprints.flatMap(p => p.cells);
    const reused = request.filter(cell=>previous.has(cell)).length;
    notify({stage:'inspect', number:i+1, reserved:request.length});
    inspect(request, observed);
    const conflicts = footprints.map(p => ({key:p.key, cells:p.cells.filter(c=>blocked.has(c))}))
      .filter(p => p.cells.length);
    rounds.push({
      mode: sweep ? 'sweep' : 'targeted',
      ...proposed, observed, reused, conflicts
    });
    if (conflicts.length) {
      notify({stage:'veto', number:i+1, pieces:conflicts.length});
      continue;
    }
    notify({stage:'audit', number:i+1});
    const evidence = {blocked:ascending(blocked), clear:ascending(clear), faults:ascending(faults)};
    const checked = audit({...sheet,...evidence},proposed);
    if (!checked.ok) throw new Error('Layout withheld. ' + checked.errors[0]);
    return {schema,config,model,rounds,evidence,cuts:checked.cuts,area:checked.area};
  }
  throw new Error('No consistent layout after the complete survey. Nothing released.');
}

export function run(config, pixels, notify=()=>{}) {
  const sheet=settings(config);
  notify({stage:'scan'});
  const model=scout(sheet,pixels);
  return decide(sheet,model,cell=>examine(sheet,pixels,model,cell),notify);
}

// Reconstruct decisions from recorded sensor outputs. No image is inferred
// from a digest. A real photograph is deliberately absent from the receipt.
export function replayEvidence(report) {
  if (report?.schema !== schema || !Array.isArray(report.rounds) ||
      !report.rounds.length || report.rounds.length > policy.targetedRounds+1) {
    throw new Error('Unrecognized receipt or invalid number of rounds.');
  }
  const sheet=settings(report.config);
  const size=sheet.cols*sheet.rows;
  const model=report.model;
  if (!Array.isArray(model?.background) || model.background.length !== 3 ||
      !model.background.every(c=>Number.isInteger(c) && c>=0 && c<=255) ||
      !Number.isInteger(model.dispersion) || model.dispersion<0 || model.dispersion>16 ||
      model.cutoff !== Math.max(28,4*model.dispersion+6) || model.coarseSamples!==64 ||
      model.coarseMinimum!==12 || model.minGroup!==7 || model.minHits!==32) {
    throw new Error('Invalid scout model in receipt.');
  }
  const observed = new Map();
  for (const round of report.rounds) {
    if (!Array.isArray(round.observed) || round.observed.length>size) throw new Error('Invalid inspection list.');
    for (const reading of round.observed) {
      if (observed.has(reading?.cell)) throw new Error('Inspection repeated in receipt.');
      observed.set(reading?.cell,reading);
    }
  }
  const repeat=decide(sheet,model,cell=>observed.get(cell),()=>{});
  if (JSON.stringify(repeat) !== JSON.stringify(report)) throw new Error('Replay disagrees with recorded decisions.');
  return repeat;
}

// Main-thread release gate. Derive evidence again from the caller's own
// image copy and settings, with no reliance on worker-reported cut sizes.
export function verifyResult(config, pixels, report) {
  const sheet=settings(config), {width,height,pad,orders,manual}=sheet;
  const equal=(left,right)=>JSON.stringify(left)===JSON.stringify(right);
  const model=scout(sheet,pixels);
  if (report?.schema!==schema || !equal({width,height,pad,orders,manual},report.config) ||
      !equal(model, report.model) || !Array.isArray(report.rounds) || !report.rounds.length ||
      report.rounds.length>policy.targetedRounds+1) throw new Error('Stale settings or incompatible inspection.');
  const blocked=new Set([...model.coarse,...manual]), clear=new Set(), faults=new Set();
  for (const round of report.rounds) {
    if (!Array.isArray(round.observed) || round.observed.length > sheet.rows*sheet.cols) {
      throw new Error('Invalid inspection count.');
    }
    for (const reading of round.observed) {
      const [cell]=cells([reading?.cell],sheet.cols*sheet.rows);
      if (blocked.has(cell) || clear.has(cell) || !equal(examine(sheet,pixels,model,cell),reading)) {
        throw new Error('Inspection evidence does not match these pixels.');
      }
      if (failsInspection(reading)) {
        blocked.add(cell);
        faults.add(cell);
      } else clear.add(cell);
    }
  }
  const evidence={blocked:ascending(blocked),clear:ascending(clear),faults:ascending(faults)};
  const checked=audit({...sheet,...evidence},report.rounds.at(-1));
  if (!checked.ok || !equal(checked.cuts,report.cuts) || checked.area!==report.area ||
      !equal(evidence,report.evidence)) throw new Error('Independent check failed. No layout released.');
  return checked;
}
