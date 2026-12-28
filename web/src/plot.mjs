import { icon } from './icons.mjs';
import { failsInspection } from './vision.mjs';

const round2=n=>Number(n.toFixed(3));
const counter=n=>String(n).padStart(2,'0');

function ruler(node, length, vertical) {
  const step=[5,10,20,25,50,100,200,250,500,1000].find(v=>v>=length/7);
  node.replaceChildren();
  for (let n=0; n<=length; n+=step/5) {
    const tick=document.createElement('span');
    tick.style[vertical?'top':'left']=(100*n/length)+'%';
    if (n%step===0) {
      tick.className='long';
      tick.textContent=String(n);
    }
    node.append(tick);
  }
}

export function measurePlot(sheet) {
  const bench=document.getElementById('bench');
  const plot=document.getElementById('plot');
  const narrow=bench.clientWidth<570;
  const fit=Math.min((bench.clientWidth-(narrow?57:89))/sheet.width,
    (bench.clientHeight-(narrow?56:81))/sheet.height);
  plot.style.width=Math.max(1,fit*sheet.width)+'px';
  plot.style.height=Math.max(1,fit*sheet.height)+'px';
  ruler(document.getElementById('x-axis'),sheet.width,false);
  ruler(document.getElementById('y-axis'),sheet.height,true);
}

function pieceTag(p, sheet, conflict, bright, n) {
  const part=sheet.pieces.find(item=>item.key===p.key);
  const {pitch,pad,width,height}=sheet;
  const x=p.x*pitch+pad, y=p.y*pitch+pad;
  const w=p.rotated?part.h:part.w,h=p.rotated?part.w:part.h;
  const delta=Math.min(width,height)/400;
  const color=conflict?'#ffb593':bright?'#183830':'#cfecff';
  const ink=bright?'#0c2a26':'#fff';
  const bg=conflict?'#802906':bright?'#fffdf0':'#001f57';
  const mark=bright?'#163930':'#d6ff9b';
  const label=sheet.orders.find(o=>o.id===part.id).qty>1?part.id+' '+p.key.split('.')[1]:part.id;
  const title=`${p.key} • ${w} × ${h} mm at (${x}, ${y})${p.rotated?' • rotated':''}${part.rush?' • rush':''}`;
  const details=w+' × '+h;
  const size=Math.min(15*delta,h*.25,w/(Math.max(label.length,details.length*.72)*.67+1.4));
  const index=Math.min(9*delta,h*.115,w*.12);
  const corner=Math.min(7*delta,w/5,h/5);
  const showType=size>=delta*5.2, showIndex=showType && h>size*4 && w>size*4;
  const flag=part.rush?`<path d="M0 11V1Q3 0 5 1T10 1V8Q7 9 5 8T0 8" stroke="${mark}" fill="${mark}" stroke-width=".8" transform="translate(${w-index*2.05} ${index}) scale(${index/12})"/>`:'';
  const turn=p.rotated?`<path d="M1 6a5.5 5.5 0 1 1 1 4M1 2v4h4" fill="none" stroke="${ink}" opacity=".95" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" transform="translate(${w-index*2} ${h-index*2}) scale(${index/12})"/>`:'';
  return `<g class="piece${conflict?' conflict':''}" data-part="${part.id}" transform="translate(${x} ${y})">
    <title>${title}</title>
    <rect class="piece-fill" width="${w}" height="${h}" fill="${bg}" fill-opacity="${conflict?'.42':bright?'.25':'.24'}" stroke="${color}" stroke-width="${1.15*delta}"/>
    <path d="M0 ${corner}V0H${corner} M${w-corner} 0H${w}V${corner} M${w} ${h-corner}V${h}H${w-corner} M${corner} ${h}H0V${h-corner}" fill="none" stroke="${conflict?'#ff9565':mark}" stroke-width="${Math.min(2*delta,corner/2)}"/>
    ${showIndex?`<text x="${index*.9}" y="${index*1.85}" font-size="${index}" class="drawing-no" fill="${ink}" opacity=".82">${counter(n)}</text>${flag}${turn}`:''}
    ${showType?`<text x="${w/2}" y="${h/2-size*.12}" text-anchor="middle" font-size="${round2(size)}" fill="${ink}" class="part-name">${label}</text>
    <text x="${w/2}" y="${h/2+size*1.07}" text-anchor="middle" font-size="${round2(size*.735)}" class="part-size" fill="${ink}">${details}</text>`:''}
  </g>`;
}

function cellLayer(sheet, indices, style) {
  const {cols,pitch}=sheet;
  const attrs=style==='manual'?'fill="url(#byHand)" stroke="#382950"':
    style==='fine'?'fill="url(#detail)" stroke="#ff643f"':'fill="url(#damage)" stroke="#ffb472"';
  const rects=indices.map(cell=>`<rect x="${(cell%cols)*pitch}" y="${Math.floor(cell/cols)*pitch}" width="${pitch}" height="${pitch}"/>`);
  return `<g ${attrs} stroke-width="${pitch/28}" pointer-events="none">${rects.join('')}</g>`;
}

function patterns(pitch) {
  const step=pitch/3;
  const pattern=(id,bg,fg)=>`<pattern id="${id}" width="${step}" height="${step}" patternUnits="userSpaceOnUse" patternTransform="rotate(42)">
    <rect width="${step}" height="${step}" fill="${bg}" fill-opacity=".72"/>
    <rect width="${step*.33}" height="${step}" fill="${fg}" fill-opacity=".95"/>
  </pattern>`;
  return `<defs>
    ${pattern('damage','#e96d34','#ffd0a8')}
    ${pattern('detail','#f34b32','#ffb7a3')}
    ${pattern('byHand','#5f4797','#e1cbff')}
    <pattern id="marking" width="${pitch}" height="${pitch}" patternUnits="userSpaceOnUse">
      <path d="M0 ${pitch}V0H${pitch}" fill="none" stroke="white" opacity=".75" stroke-width="${pitch*.06}"/>
    </pattern>
  </defs>`;
}

export function draw(sheet, report, view, marking, manual, cursor, showCursor) {
  const svg=document.getElementById('overlay');
  const {width,height,pitch,cols,rows}=sheet;
  svg.setAttribute('viewBox',`0 0 ${width} ${height}`);
  let html=patterns(pitch);
  let alt=`${width} by ${height} millimetre sheet.`;
  const round=report?.rounds[view];
  if (round && !marking) {
    const bad=new Set(round.conflicts.map(c=>c.key));
    const [r,g,b]=report.model.background;
    const bright=.299*r+.587*g+.114*b>154;
    html+=round.placements.map((p,i)=>pieceTag(p,sheet,bad.has(p.key),bright,i+1)).join('');
    alt+=` Layout ${view+1}. ${round.placements.length} placements. ${bad.size} conflict(s).`;
    const fine=report.rounds.slice(0,view+1).flatMap(t=>t.observed.filter(failsInspection).map(c=>c.cell));
    html+=cellLayer(sheet,report.model.coarse,'coarse')+cellLayer(sheet,fine,'fine');
  }
  if (marking) {
    if (report) html+=cellLayer(sheet,report.model.coarse,'coarse')+cellLayer(sheet,report.evidence.faults,'fine');
    html+=`<rect width="${cols*pitch}" height="${rows*pitch}" fill="url(#marking)"/>`;
    if (showCursor) {
      html+=`<rect x="${cursor%cols*pitch}" y="${Math.floor(cursor/cols)*pitch}" width="${pitch}" height="${pitch}" fill="#f2ff7a" fill-opacity=".32" stroke="#eeff56" stroke-width="${pitch*.12}"/>`;
    }
  }
  if (marking || round) html+=cellLayer(sheet,manual,'manual');
  svg.innerHTML=html;
  svg.setAttribute('aria-label',alt);
}

export function legend(report, view, sheet) {
  if (!report || view<0) {
    return `<span class="row">${icon('photo')}Original scan</span><span>${sheet.pxWidth} × ${sheet.pxHeight} px · normalized</span>`;
  }
  const round=report.rounds[view];
  const fine=report.rounds.slice(0,view+1).some(t=>t.observed.some(failsInspection));
  return `<div class="legend-items row">
    <span><b class="key cut"></b>Blank</span>
    ${report.model.coarse.length?'<span><b class="key damage"></b>Damage</span>':''}
    ${fine?'<span><b class="key detail"></b>Fine scan</span>':''}
    ${sheet.manual.length?'<span><b class="key manual"></b>Manual</span>':''}
    </div>
    <span class="grid-label">${round.conflicts.length?round.conflicts.length+' flagged':sheet.pitch+' mm grid'}</span>`;
}
