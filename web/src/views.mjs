import { icon } from './icons.mjs';
import { samples } from './samples.mjs';
import { failsInspection } from './vision.mjs';

export function escapeText(value) {
  return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
const n=value=>value.toLocaleString('en-US');
const plural=(v,word)=>n(v)+' '+word+(v===1?'':'s');
const partName=key=>key.replace('.',' ');
const strategyNames={
  'large-first':'Large first','small-first':'Small first','edge-fit':'Edge contact',
  compact:'Compact beam','fill-gaps':'Fill gaps',wide:'Wide beam',empty:'No placements',
  enumerate:'Enumeration'
};
const proofs={
  'all-fit':'Every requested piece fits.',
  'area-bound':'The result reaches the grid area bound for these objectives.',
  enumerated:'The solver exhausted the remaining small search space.',
  null:'A better layout may exist. This was a bounded search.'
};

export function orderHTML(order,index) {
  const field=(key,label,numeric)=>`<input name="${key}" aria-label="${label}, line ${index+1}" value="${escapeText(order[key])}" autocomplete="off" ${numeric?'inputmode="numeric" maxlength="4"':'maxlength="16" spellcheck="false"'}>`;
  const toggle=(key,label,glyph)=>`<button type="button" name="${key}" class="switch ${key}" title="${label}" aria-label="${label}, line ${index+1}" aria-pressed="${!!order[key]}">${icon(glyph)}</button>`;
  return `<div class="order-row" data-line="${index}">
    ${field('id','Part ID',false)}${field('w','Width in millimetres',true)}${field('h','Height in millimetres',true)}${field('qty','Quantity',true)}
    ${toggle('rotate','Allow 90° rotation','rotate')}${toggle('rush','Rush priority','flag')}
    <button class="remove" name="remove" title="Remove part" aria-label="Remove line ${index+1}">${icon('close')}</button>
  </div>`;
}

export function sampleHTML(current) {
  const hints=['Watch two repairs recover the full order.','See which rush orders stay pending.','Plan around a torn corner.'];
  return `<p class="intro">These generated sheets have their own cut lists. Choosing one replaces the current photo, marks and edits.</p>
  <div class="choices">${samples.map((s,i)=>`<button class="choice" data-sample="${s.id}">
    <b class="swatch ${s.id}"></b><div><strong>${s.name} · ${s.width} × ${s.height} mm</strong>
    <small>${hints[i]}</small></div>${icon(current===s.id?'reset':'next')}</button>`).join('')}</div>`;
}

export function summary(report, sheet, busy, failed, marking) {
  if (!report || marking) {
    const heading=marking?'Mark hidden damage':busy?'Planning cuts…':failed?'Plan withheld':'Ready to plan';
    const sub=marking?'Select extra cells on the scan. Replan to apply your exclusions.':
      busy?'Checking pixels, trying layouts and verifying coordinates.':
      failed?'Resolve the message above and try again. No previous cuts can be exported.':
      'Run the planner to check your cut list against this sheet.';
    return `<div class="waiting"><span>${icon(marking?'brush':busy?'clock':failed?'alert':'plan')}${heading}</span><p>${sub}</p></div>`;
  }
  const last=report.rounds.at(-1), count=report.cuts.length, t=sheet.pieces.length;
  const cover=(report.area*100/(sheet.width*sheet.height)).toFixed(1);
  const partial=last.unplaced.length>0;
  const heading=!count?'No fit found':partial?'Partial layout':'Layout checked';
  const metric=(value,label)=>`<div><strong>${value}</strong><span>${label}</span></div>`;
  return `<div class="row spread outcome-head"><span class="row result-state${partial?' partial':''}">${icon(partial?'alert':'done')}${heading}</span>
    <button class="quiet" data-trace>View trace${icon('next')}</button></div>
  <div class="figures">
    ${metric(count+'<em> / '+t+'</em>','Placed')}
    ${metric(cover+'<em>%</em>','Sheet used')}
    ${metric(report.rounds.length-1,report.rounds.length===2?'Replan':'Replans')}
  </div>
  ${partial?`<div class="held">Pending · ${last.unplaced.map(partName).join(', ')}</div>`:''}`;
}

export function viewButtons(report, view) {
  const button=(label,v)=>`<button data-view="${v}" aria-pressed="${v===view}">${label}</button>`;
  return button('Scan',-1)+(report?.rounds.map((r,i)=>
    button(i===report.rounds.length-1?'Final plan':'Draft '+(i+1),i)).join('')||'');
}

export function runTrail(report, view, sheet) {
  const {rounds, model, evidence}=report;
  const last=rounds.length-1;
  const block=(glyph,title,description,i,kind)=>`<button data-view="${i}" aria-pressed="${view===i}" class="step ${kind}">
    <span class="node">${icon(glyph)}</span>
    <span class="step-copy"><strong>${title}</strong><small>${description}</small></span></button>`;
  const row=[block('scan','Surface scan',plural(model.coarse.length,'cell')+' blocked',-1,'start'),
    ...rounds.map((r,i)=>i===last?
      block('done','Final check',plural(report.cuts.length,'cut')+' checked',i,'finish'):
      block('alert','Draft '+(i+1),plural(r.conflicts.length,'conflict'),i,'veto'))];
  const info=evidence.faults.length?`Fine inspection ruled out ${plural(evidence.faults.length,'extra cell')}.`:
      'Fine inspection found no further conflicts.';
  const dim=sheet.cols*sheet.rows-evidence.clear.length-evidence.blocked.length;
  return `<div class="row spread"><h2>Inspection trail</h2><button data-trace class="quiet">${icon('trace')}Details</button></div>
    <div class="steps">${row.join('<span class="connector">'+icon('arrow')+'</span>')}</div>
    <p>${info} ${plural(evidence.clear.length,'cell')} passed. ${dim?plural(dim,'other cell')+' stayed uninspected.':'Every cell has a decision.'}</p>`;
}

export function traceHTML(report,sheet) {
  const {model,rounds,area,cuts,evidence}=report;
  const last=rounds.at(-1);
  const card=(glyph,title,copy,foot,v)=>`<section class="trace-block">
    <div class="row spread"><h3 class="row">${icon(glyph)}${title}</h3><button class="quiet" data-jump="${v}">Show${icon('next')}</button></div>
    <p>${copy}</p><div class="mono">${foot}</div></section>`;
  const scout=card('scan','Surface model',
    `Sampled ${model.coarseSamples} pixels per ${sheet.pitch} mm cell. ${plural(model.coarse.length,'cell')} crossed the coarse threshold. ${plural(sheet.manual.length,'manual mark')} supplied.`,
    `${sheet.cols} × ${sheet.rows} GRID · RGB ${model.background.join('/')} · Δ ≥ ${model.cutoff}`,-1);
  const traces=rounds.map((r,i)=>{
    const faults=r.observed.filter(failsInspection), count=r.placements.length;
    const change=r.conflicts.length?
      `Rejected ${r.conflicts.map(c=>partName(c.key)).join(', ')}. Added ${plural(faults.length,'exclusion')} and replanned.`:
      `No conflicts under the ${plural(count,'reservation')}. ${proofs[r.stats.proof]}`;
    const text=(r.mode==='sweep'?'After three vetoes the agent inspected every remaining cell before planning. ':'')+
      `${plural(r.observed.length,'new cell')} inspected, ${n(r.reused)} prior checks reused. ${change}`;
    return card(r.conflicts.length?'alert':'plan','Pass '+(i+1)+' · '+strategyNames[r.stats.strategy],text,
      `${n(r.stats.evaluated)} ANCHORS · ${n(r.stats.states)} STATES${r.stats.exhausted?' · BUDGET REACHED':''}`,i);
  }).join('');
  const total=rounds.reduce((sum,r)=>sum+r.stats.evaluated,0);
  const note=last.unplaced.length?` Pending work remains for ${last.unplaced.map(partName).join(', ')}.`:'';
  return `<div class="trace-list">${scout}${traces}
    <section class="trace-block final"><h3 class="row">${icon('shield')}Independent audit</h3>
    <p>Rechecked the original pixels and rebuilt ${plural(cuts.length,'cut')} from the order dimensions. Verified bounds, rotation, spacing, identities and cell evidence.${note}</p>
    <div class="mono">${n(area)} mm² PLACED · ${n(total)} TOTAL ANCHORS</div></section></div>
    <p class="hint">The fine check flags at least ${model.minGroup} connected outlier pixels or ${model.minHits} scattered outliers per 32 × 32 cell. It found ${plural(evidence.faults.length,'additional cell')} on this run. A check cannot establish the physical condition of the sheet.</p>`;
}

export function settingsHTML(sheet, upload, hasImage) {
  const number=(label,id,current,min,max)=>`<label>${label} <span>mm</span><input type="number" id="${id}" min="${min}" max="${max}" step="1" value="${current}"></label>`;
  return `${upload?`<p class="intro">Use an overhead photo of a single-color remnant. Crop exactly to all four edges, avoid glare and keep the sheet flat.</p>
    <label class="file-zone">${icon('photo')}Choose a JPEG or PNG<input id="photo-file" type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png"></label>
    <div class="preview" id="photo-preview" hidden><canvas id="thumb"></canvas><span id="photo-size"></span></div>`:
    '<p class="intro">Enter measured dimensions. The allowance reserves space on every side of each blank, including at the sheet edge.</p>'}
    <div class="fields">${number('Width','width',sheet.width,50,3000)}${number('Height','height',sheet.height,50,3000)}
    ${number('Allowance','pad',sheet.pad,0,10)}</div>
    <p class="hint" id="grid-note"></p>
    <p class="hint">${upload?'Up to 12 MB and 24 megapixels. Photos stay in this tab. Your cut list carries over. A new photo clears manual marks.':
      (hasImage?'The cropped image must match the sheet proportions within 2%. ':'The generated sample will be redrawn to scale. ')+'Changing dimensions clears manual marks.'}</p>
    <p class="problem" id="form-error" role="alert" hidden></p>
    <div class="modal-actions"><button class="button" data-close>Cancel</button><button id="save-sheet" class="button solid" ${upload?'disabled':''}>${icon('scan')}Apply &amp; plan</button></div>`;
}

export function csvHTML() {
  return `<p class="intro">Paste up to 18 individual pieces or choose a CSV file. Use whole millimetres and 1 for yes, 0 for no. Importing replaces the cut list.</p>
    <label class="file-zone compact">${icon('upload')}Choose CSV<input type="file" id="csv-file" accept=".csv,text/csv"></label>
    <label class="csv-label" for="csv-input">Order rows</label>
    <textarea id="csv-input" rows="7" spellcheck="false" maxlength="8192"></textarea>
    <p class="problem" id="form-error" role="alert" hidden></p>
    <div class="modal-actions"><button id="template" class="quiet">${icon('download')}Get template</button><button id="apply-csv" class="button solid">Import &amp; plan</button></div>`;
}

export function exportHTML(report,sheet,checksum) {
  const last=report.rounds.at(-1);
  const file=(action,ico,name,note,disabled=false)=>`<button class="file-out row" data-download="${action}" ${disabled?'disabled':''}>
    ${icon(ico)}<span><strong>${name}</strong><small>${note}</small></span>${icon('download')}</button>`;
  const rows=report.cuts.map((c,i)=>`<tr><td>${i+1}</td><td>${c.key}</td><td>${c.x}</td><td>${c.y}</td><td>${c.w} × ${c.h}</td><td>${c.rotated?'90°':'0°'}</td></tr>`).join('');
  return `<p class="intro">${sheet.width} × ${sheet.height} mm sheet · ${sheet.pad} mm per-side allowance. Measure from the top left, rightward and down.</p>
    ${last.unplaced.length?`<p class="warning-note">Pending · ${last.unplaced.join(', ')}. These parts have no cut coordinates.</p>`:''}
    ${rows?`<div class="scroll-table"><table><thead><tr><th>#</th><th>Part</th><th>X</th><th>Y</th><th>W × H</th><th>Turn</th></tr></thead><tbody>${rows}</tbody></table></div>`:''}
    <div class="files">
    ${file('svg','plan','Layout SVG','Measured review drawing',!report.cuts.length)}
    ${file('csv','table','Coordinates CSV','Placed and pending pieces')}
    ${file('json','receipt','Run receipt JSON','Trace and evidence, no image',!checksum)}
    </div>
    <p class="hint">${checksum?'Receipt '+checksum.slice(0,12)+' · ':'Open the local file or use HTTPS for receipt hashing. '}Review the vinyl before cutting. These files do not control equipment.</p>
    <div class="modal-actions"><button class="button" data-close>Close</button><button class="button solid" id="print-plan" ${!report.cuts.length?'disabled':''}>${icon('print')}Print review</button></div>`;
}

export function guideHTML() {
  return `<p class="intro">Scrapshift fits rectangular blanks around visible damage in leftover sign vinyl. Everything runs in your browser.</p>
    <ol class="guide">
      <li><strong>Start with a remnant.</strong> Try Cobalt blue, then switch between the two rejected drafts and the final plan. Load a photo to use your own sheet.</li>
      <li><strong>Set the scale.</strong> Click the measurements under the sheet name. Enter its real width, height and the allowance on each edge of a piece. Two adjacent 5 mm allowances leave at least 10 mm between cuts.</li>
      <li><strong>Enter the order.</strong> Edit the list or import CSV. The circular arrow allows a quarter turn. The flag gives that line rush priority. The planner tries to fit the most rush pieces, then the most pieces overall, then the largest cut area.</li>
      <li><strong>Inspect the plan.</strong> Run the planner. Orange cells mark broad damage. Red cells failed a finer check. Review every placement against the actual sheet. Use Mark damage to add exclusions by clicking, dragging or pressing the arrow keys and Space. Select Replan.</li>
      <li><strong>Export the checked layout.</strong> The coordinates are in millimetres. The JSON receipt includes part IDs, measurements and evidence. It excludes the source photo. A reload clears your changes.</li>
    </ol>
    <details><summary>What the agent checks</summary><p>It estimates the dominant vinyl color from the image, excludes strong outliers, searches for layouts and looks for fine scratches under proposed pieces. A failed inspection adds a new exclusion and triggers another search. A separate auditor rechecks the reservations and actual cut dimensions.</p></details>
    <details><summary>Where the plan can be wrong</summary><p>Use uniform stock only. Perspective, uneven lighting, patterned vinyl, glare and faint or hidden damage can fool the detector. The search rounds footprints up to a grid and has a fixed work limit. A pending part may still fit with manual nesting. Sheet use means placed blank area divided by total stock area. No savings are inferred.</p></details>
    <div class="modal-actions"><button data-close class="button solid">Got it</button></div>`;
}
