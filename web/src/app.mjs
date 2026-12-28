import { samples, renderSample } from './samples.mjs';
import { stock, settings, parseOrders, writeOrders, checkScale, imageHeader, limits } from './input.mjs';
import { verifyResult } from './engine.mjs';
import { receipt, manifest, drawing } from './release.mjs';
import { createJob } from './session.mjs';
import { icon, hydrate } from './icons.mjs';
import { measurePlot, draw, legend } from './plot.mjs';
import { orderHTML, sampleHTML, summary, viewButtons, runTrail, traceHTML, settingsHTML, csvHTML, exportHTML, guideHTML } from './views.mjs';

const el=id=>document.getElementById(id);
const listen=(id,event,fn)=>el(id).addEventListener(event,fn);
const click=(id,fn)=>listen(id,'click',fn);
const modal=el('modal');
const state={
  sample:null, photo:null, sheet:null, pixels:null, orders:[], manual:[],
  report:null, packet:null, view:-1, busy:false, error:false, job:null, revision:0,
  marking:false, marks:new Set(), cursor:0, byKey:false, stroke:null,
  expanded:false
};

function message(text) {
  el('announce').textContent=text;
}
function warn(text='') {
  state.error=!!text;
  el('warning').hidden=!text;
  el('warning').textContent=text;
  if (text) message(text);
}
function modalError(text='') {
  const box=el('form-error');
  if (box) {
    box.hidden=!text;
    box.textContent=text;
  }
}
function present(title,body,mode='') {
  el('modal-title').textContent=title;
  el('content').innerHTML=body;
  modal.className=mode;
  modal.showModal();
  modal.scrollTop=0;
}
function download(name,data,type) {
  const url=URL.createObjectURL(new Blob([data],{type}));
  const a=document.createElement('a');
  a.href=url;
  a.download=name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
  message('Download requested for '+name+'.');
}

function paintSheet(sheet,pixels) {
  const canvas=el('scan');
  canvas.width=sheet.pxWidth;
  canvas.height=sheet.pxHeight;
  canvas.getContext('2d').putImageData(new ImageData(pixels,canvas.width,canvas.height),0,0);
  el('sheet-title').textContent=state.sample?.name || 'My remnant';
  el('source-tag').textContent=state.sample?'Sample':'Photo';
  el('dimensions').textContent=sheet.width+' × '+sheet.height+' mm';
  el('allowance').textContent=sheet.pad+' mm allowance';
  measurePlot(sheet);
}

function renderPlot() {
  const {report,sheet,view,manual,marking,marks,cursor,byKey}=state;
  draw(sheet,report,view,marking,marking?[...marks]:manual,cursor,byKey);
  el('legend').innerHTML=legend(report,view,sheet);
  el('legend').hidden=marking;
  const round=report?.rounds[view];
  const note=el('preview-caption');
  note.hidden=marking || !round?.conflicts.length;
  if (!note.hidden) {
    note.textContent='Rejected draft · '+round.conflicts.map(p=>p.key.replace('.',' ')).join(', ')+' failed inspection.';
  }
  if (marking) {
    const col=cursor%sheet.cols+1,row=Math.floor(cursor/sheet.cols)+1;
    el('marks').textContent=marks.size+' manual · cell '+col+', '+row;
  }
}

function showView(view) {
  if (state.marking || view< -1 || view>=(state.report?.rounds.length??0)) return;
  state.view=view;
  const last=(state.report?.rounds.length??0)-1;
  const final=!!state.report && view===last;
  for (const btn of document.querySelectorAll('[data-view]')) btn.setAttribute('aria-pressed',String(Number(btn.dataset.view)===view));
  el('export').disabled=!final;
  el('export').title=final?'Export checked coordinates and trace':'Select the final plan before exporting';
  el('view-status').textContent=view===-1?'Original scan':final?'Final plan selected. Export available.':'Rejected draft '+(view+1);
  renderPlot();
}

function bookState() {
  const count=state.orders.reduce((sum,o)=>sum+(/^\d+$/.test(o.qty)?Number(o.qty):0),0);
  el('count').textContent=count+' / '+limits.pieces+' pieces';
  el('count').classList.toggle('too-many',count>limits.pieces);
  el('add').disabled=state.marking || count>=limits.pieces || state.orders.length>=limits.pieces;
  el('run').disabled=state.busy || state.marking;
  el('run').innerHTML=state.busy?icon('clock')+'Planning…':icon('play')+'Run planner';
}

function render() {
  const {sheet,report,busy,error,marking}=state;
  el('outcome').innerHTML=summary(report,sheet,busy,error,marking);
  el('views').innerHTML=viewButtons(report,state.view);
  el('views').hidden=marking;
  el('mark').setAttribute('aria-pressed',String(marking));
  el('mark').innerHTML=icon(marking?'close':'brush')+(marking?'Exit marking':'Mark damage');
  el('mark').disabled=busy;
  el('mark-grid').hidden=!marking;
  el('mark-foot').hidden=!marking;
  el('board').classList.toggle('marking',marking);
  for (const id of ['samples','upload','settings','reset','import']) el(id).disabled=marking;
  el('rows').inert=marking;
  el('trail').hidden=!report || marking;
  el('trail').innerHTML=report&&!marking?runTrail(report,state.view,sheet):'';
  bookState();
  if (marking) {
    el('export').disabled=true;
    renderPlot();
  } else showView(state.view);
}

function cancelJob() {
  state.revision++;
  state.job?.cancel();
  state.job=null;
  state.busy=false;
  state.report=null;
  state.packet=null;
  state.view=-1;
  el('print').replaceChildren();
  warn();
}
function edited() {
  cancelJob();
  render();
}

function showOrders(focus=-1) {
  el('rows').innerHTML=state.orders.map(orderHTML).join('');
  if (focus>=0) el('rows').children[focus]?.querySelector('input')?.select();
  bookState();
}
function readOrders() {
  const positive=value=>/^[0-9]+$/.test(String(value))?Number(value):NaN;
  return state.orders.map(o=>({...o,w:positive(o.w),h:positive(o.h),qty:positive(o.qty)}));
}

async function execute() {
  if (state.marking) return;
  cancelJob();
  const revision=state.revision;
  try {
    const config=settings({...state.sheet,orders:readOrders(),manual:state.manual});
    state.sheet=config;
    state.busy=true;
    render();
    const progress={scan:'Inspecting surface',plan:'Searching for placements',inspect:'Checking proposed cuts',veto:'Rejecting conflicts',sweep:'Checking all remaining cells',audit:'Auditing layout'};
    state.job=createJob(config,state.pixels,e=>message(progress[e.stage]||'Planning'));
    const report=await state.job.promise;
    if (revision!==state.revision) return;
    let packet=null;
    if (globalThis.crypto?.subtle) packet=await receipt(state.sample?.id??null,config,state.pixels,report);
    else verifyResult(config,state.pixels,report);
    if (revision!==state.revision) return;
    state.report=report;
    state.packet=packet;
    state.view=report.rounds.length-1;
    message(`${report.cuts.length} of ${config.pieces.length} pieces placed in ${report.rounds.length} passes.`);
  } catch (error) {
    if (revision!==state.revision) return;
    warn(error.message||'The layout could not be validated.');
  } finally {
    if (revision===state.revision) {
      state.busy=false;
      state.job=null;
      render();
    }
  }
}

function useSample(sample) {
  cancelJob();
  state.photo?.close();
  state.photo=null;
  state.sample=sample;
  state.sheet=stock(sample.width,sample.height,sample.pad);
  state.orders=sample.orders.map(order=>({...order}));
  state.manual=[];
  state.pixels=renderSample(sample.id,state.sheet.pxWidth,state.sheet.pxHeight);
  paintSheet(state.sheet,state.pixels);
  showOrders();
  execute();
}
function sampleDialog() {
  present('Choose a sample',sampleHTML(state.sample?.id));
  for (const btn of modal.querySelectorAll('[data-sample]')) btn.onclick=()=>{
    modal.close();
    useSample(samples.find(s=>s.id===btn.dataset.sample));
  };
}

function raster(photo,sheet) {
  checkScale(photo.width,photo.height,sheet);
  const c=document.createElement('canvas');
  c.width=sheet.pxWidth;
  c.height=sheet.pxHeight;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(photo,0,0,c.width,c.height);
  return ctx.getImageData(0,0,c.width,c.height).data;
}

function sheetDialog(upload) {
  present(upload?'Load a sheet photo':'Sheet settings',settingsHTML(state.sheet,upload,!!state.photo));
  let candidate=null, serial=0,closed=false;
  const read=()=>stock(el('width').valueAsNumber,el('height').valueAsNumber,el('pad').valueAsNumber);
  function updateNote() {
    modalError();
    try {
      const s=read();
      const dw=s.width%s.pitch,dh=s.height%s.pitch;
      el('grid-note').textContent=`${s.cols} × ${s.rows} cells at ${s.pitch} mm. Each cut reserves its allowance and rounds up to whole cells.`+
        ((dw||dh)?` Excluded margins are ${dw} mm right and ${dh} mm bottom.`:'');
    } catch (error) { el('grid-note').textContent=error.message; }
  }
  updateNote();
  for (const id of ['width','height','pad']) listen(id,'input',updateNote);
  modal.addEventListener('close',()=>{
    closed=true;
    candidate?.close();
  },{once:true});
  if (upload) listen('photo-file','change',async e=>{
    const token=++serial;
    const file=e.target.files[0];
    candidate?.close();
    candidate=null;
    el('save-sheet').disabled=true;
    el('photo-preview').hidden=true;
    modalError();
    if (!file) return;
    try {
      if (file.size>limits.fileBytes) throw new Error('Choose a JPEG or PNG under 12 MB.');
      const buffer=await file.arrayBuffer();
      const header=imageHeader(new Uint8Array(buffer));
      const image=await createImageBitmap(new Blob([buffer],{type:header.type}),{imageOrientation:'from-image'});
      if (closed || serial!==token) {image.close(); return;}
      candidate=image;
      const preview=el('thumb');
      preview.width=160;
      preview.height=100;
      const zoom=Math.min(160/image.width,100/image.height);
      preview.getContext('2d').drawImage(image,0,0,image.width*zoom,image.height*zoom);
      el('photo-size').textContent=image.width+' × '+image.height+' px · confirm measured size below';
      el('photo-preview').hidden=false;
      el('save-sheet').disabled=false;
    } catch (error) {
      if (!closed && token===serial) modalError(error.name==='InvalidStateError'?'That image did not decode. Try a different still JPEG or PNG.':error.message);
    }
  });
  click('save-sheet',()=>{
    try {
      const next=read();
      const photo=upload?candidate:state.photo;
      if (upload && !photo) throw new Error('Choose a photo first.');
      const pixels=photo?raster(photo,next):renderSample(state.sample.id,next.pxWidth,next.pxHeight);
      const resize=next.width!==state.sheet.width || next.height!==state.sheet.height;
      if (upload) {
        state.photo?.close();
        state.photo=candidate;
        state.sample=null;
        candidate=null;
      }
      cancelJob();
      if (resize || upload) state.manual=[];
      state.pixels=pixels;
      state.sheet=next;
      modal.close();
      paintSheet(next,pixels);
      execute();
    } catch (error) {modalError(error.message);}
  });
}

function csvDialog() {
  present('Import cut list',csvHTML());
  const input=el('csv-input'), fileField=el('csv-file');
  const template=writeOrders(samples[0].orders);
  try {input.value=writeOrders(readOrders());} catch {input.value=template;}
  let sequence=0;
  listen('csv-file','change',async()=>{
    const file=fileField.files[0], serial=++sequence;
    if (!file) return;
    input.value='';
    modalError();
    try {
      if (file.size>limits.csvBytes) throw new Error('Use a CSV under 8 KB.');
      const value=await file.text();
      if (input.isConnected && sequence===serial) input.value=value;
    } catch (error) {if (input.isConnected && sequence===serial) modalError(error.message);}
  });
  input.oninput=()=>{sequence++; modalError();};
  click('template',()=>download('scrapshift-orders.csv',template,'text/csv;charset=utf-8'));
  click('apply-csv',()=>{
    try {
      state.orders=parseOrders(input.value);
      modal.close();
      showOrders();
      execute();
    } catch (error) {modalError(error.message);}
  });
}

function exportDialog() {
  const {report,sheet,packet,revision}=state;
  if (!report || state.view!==report.rounds.length-1 || state.marking) return;
  present('Export checked plan',exportHTML(report,sheet,packet?.sha256),'export-modal');
  const name='scrapshift-'+(packet?.sha256.slice(0,10)??'layout');
  for (const button of modal.querySelectorAll('[data-download]')) button.onclick=()=>{
    if (state.revision!==revision) return modal.close();
    const format=button.dataset.download;
    if (format==='csv') download(name+'.csv',manifest(report),'text/csv;charset=utf-8');
    if (format==='svg') download(name+'.svg',drawing(report),'image/svg+xml');
    if (format==='json' && packet) download(name+'.json',JSON.stringify(packet,null,2)+'\n','application/json');
  };
  click('print-plan',()=>{
    if (state.revision!==revision) return modal.close();
    const area=el('print');
    area.innerHTML=`<h1>Scrapshift · Layout review</h1><p>${sheet.width} × ${sheet.height} mm · ${sheet.pad} mm allowance per side · Upper-left origin. Diagram scaled to page.</p>`+
      drawing(report).replace(/^<\?xml[^\n]+\n/,'')+el('content').querySelector('table').outerHTML+
      `<p>Pending pieces · ${report.rounds.at(-1).unplaced.join(', ')||'none'}</p><p>Verify the physical stock and every measurement before cutting.</p>`;
    modal.close();
    window.print();
  });
}

function traceDialog() {
  if (!state.report) return;
  present('Run trace',traceHTML(state.report,state.sheet),'trace-modal');
  for (const btn of modal.querySelectorAll('[data-jump]')) btn.onclick=()=>{
    modal.close();
    showView(Number(btn.dataset.jump));
    revealBoard();
  };
}
function revealBoard() {
  const b=el('board').getBoundingClientRect();
  if (b.top<0 || b.top>innerHeight/2) el('board').scrollIntoView({block:'start'});
}

function marking(open) {
  state.marking=open;
  state.marks=new Set(state.manual);
  state.stroke=null;
  state.cursor=0;
  state.byKey=false;
  render();
  if (open) el('mark-grid').focus({preventScroll:true});
  else el('mark').focus({preventScroll:true});
}
function pointerCell(e) {
  const bounds=el('mark-grid').getBoundingClientRect();
  const {width,height,pitch,cols,rows}=state.sheet;
  const x=Math.floor((e.clientX-bounds.left)/bounds.width*width/pitch);
  const y=Math.floor((e.clientY-bounds.top)/bounds.height*height/pitch);
  return (x>=0 && y>=0 && x<cols && y<rows)?y*cols+x:null;
}
function ink(cell,add) {
  if (add) state.marks.add(cell);
  else state.marks.delete(cell);
  state.cursor=cell;
}
function drag(e) {
  const cell=pointerCell(e);
  if (!state.stroke || cell===null || state.stroke.id!==e.pointerId) return;
  // Fill intervening cells even when the pointer skipped a frame.
  const cols=state.sheet.cols, from=state.cursor;
  const x=from%cols,y=Math.floor(from/cols);
  const dx=cell%cols-x,dy=Math.floor(cell/cols)-y,steps=Math.max(1,Math.abs(dx),Math.abs(dy));
  for (let i=1;i<=steps;i++) ink(Math.round(y+dy*i/steps)*cols+Math.round(x+dx*i/steps),state.stroke.add);
  renderPlot();
}
function expand() {
  state.expanded=!state.expanded;
  document.body.classList.toggle('expanded',state.expanded);
  const label=state.expanded?'Close enlarged layout':'Enlarge layout';
  el('expand').title=label;
  el('expand').setAttribute('aria-label',label);
  el('expand').innerHTML=icon(state.expanded?'collapse':'expand');
  for (const selector of ['.mast','.sheet-line','.controls','#trail','footer','.skip']) {
    document.querySelector(selector).inert=state.expanded;
  }
  el('expand').focus({preventScroll:true});
}

hydrate();
click('guide',()=>present('Quick guide',guideHTML()));
click('close',()=>modal.close());
modal.addEventListener('click',e=>{
  if (e.target.closest('[data-close]')) modal.close();
  if (e.target===modal) {
    const b=modal.getBoundingClientRect();
    if (e.clientX<b.left || e.clientX>b.right || e.clientY<b.top || e.clientY>b.bottom) modal.close();
  }
});
click('samples',sampleDialog);
click('reset',()=>useSample(state.sample||samples[0]));
click('upload',()=>sheetDialog(true));
click('settings',()=>sheetDialog(false));
click('import',csvDialog);
click('run',()=>{execute();revealBoard();});
click('export',exportDialog);
click('expand',expand);
click('mark',()=>marking(!state.marking));
click('discard-marks',()=>marking(false));
click('clear-marks',()=>{state.marks.clear();renderPlot();});
click('apply-marks',()=>{
  state.manual=[...state.marks].sort((a,b)=>a-b);
  marking(false);
  execute();
});
click('work',e=>{
  if (e.target.closest('[data-trace]')) traceDialog();
  const target=e.target.closest('[data-view]');
  if (target) {
    showView(Number(target.dataset.view));
    if (target.closest('#trail')) revealBoard();
  }
});
click('add',()=>{
  let n=state.orders.length+1;
  while (state.orders.some(o=>String(o.id).toLowerCase()==='part'+n)) n++;
  state.orders.push({id:'Part'+n,w:90,h:70,qty:1,rotate:true,rush:false});
  edited();
  showOrders(state.orders.length-1);
});
listen('rows','input',e=>{
  const target=e.target;
  if (!target.matches('input')) return;
  const order=state.orders[Number(target.closest('[data-line]').dataset.line)];
  order[target.name]=target.value;
  edited();
});
click('rows',e=>{
  const btn=e.target.closest('button');
  if (!btn) return;
  const i=Number(btn.closest('[data-line]').dataset.line);
  if (btn.name==='remove') {
    state.orders.splice(i,1);
    showOrders();
    (el('rows').children[Math.min(i,state.orders.length-1)]?.querySelector('input')||el('add')).focus();
  } else {
    const order=state.orders[i];
    order[btn.name]=!order[btn.name];
    btn.setAttribute('aria-pressed',String(order[btn.name]));
  }
  edited();
});
function highlight(id) {
  for (const p of el('overlay').querySelectorAll('.piece')) p.classList.toggle('highlight',p.dataset.part===id);
  for (const row of el('rows').children) row.classList.toggle('highlight',state.orders[Number(row.dataset.line)]?.id===id);
}
for (const event of ['mouseover','focusin']) listen('rows',event,e=>{
  const row=e.target.closest('[data-line]');
  if (row) highlight(state.orders[Number(row.dataset.line)].id);
});
for (const event of ['mouseleave','focusout']) listen('rows',event,()=>highlight(null));
listen('overlay','mouseover',e=>highlight(e.target.closest('.piece')?.dataset.part||null));
listen('overlay','mouseleave',()=>highlight(null));

listen('mark-grid','pointerdown',e=>{
  if (!state.marking || e.button!==0 || state.stroke) return;
  const cell=pointerCell(e);
  if (cell===null) return;
  state.byKey=false;
  state.stroke={id:e.pointerId,add:!state.marks.has(cell)};
  e.currentTarget.setPointerCapture(e.pointerId);
  ink(cell,state.stroke.add);
  renderPlot();
});
listen('mark-grid','pointermove',drag);
for (const name of ['pointerup','pointercancel','lostpointercapture']) listen('mark-grid',name,e=>{
  if (e.pointerId===state.stroke?.id) state.stroke=null;
});
listen('mark-grid','keydown',e=>{
  const {cols,rows}=state.sheet;
  let x=state.cursor%cols, y=Math.floor(state.cursor/cols);
  if (e.key==='ArrowRight') x=Math.min(cols-1,x+1);
  else if (e.key==='ArrowLeft') x=Math.max(0,x-1);
  else if (e.key==='ArrowUp') y=Math.max(0,y-1);
  else if (e.key==='ArrowDown') y=Math.min(rows-1,y+1);
  else if (e.key===' ' || e.key==='Enter') ink(state.cursor,!state.marks.has(state.cursor));
  else return;
  e.preventDefault();
  state.cursor=y*cols+x;
  state.byKey=true;
  renderPlot();
});
document.addEventListener('keydown',e=>{
  if (e.key!=='Escape' || modal.open) return;
  if (state.marking) marking(false);
  else if (state.expanded) expand();
});
new ResizeObserver(()=>{if (state.sheet) measurePlot(state.sheet);}).observe(el('bench'));
useSample(samples[0]);
