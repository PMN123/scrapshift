// Original procedural test sheets. Geometry is in normalized image coordinates.
// Only pixels cross the boundary into the inspection algorithm.
export const samples = [
  {
    id: 'cobalt', name: 'Cobalt blue', color: '#2045ce',
    width: 600, height: 400, pad: 5,
    orders: [
      {id:'Fascia', w:230, h:150, qty:1, rotate:true, rush:true},
      {id:'Window', w:170, h:130, qty:2, rotate:true, rush:false},
      {id:'Panel', w:150, h:110, qty:2, rotate:true, rush:false},
      {id:'Decal', w:130, h:90, qty:3, rotate:true, rush:false}
    ]
  },
  {
    id: 'citrus', name: 'Citrus yellow', color: '#edc13f',
    width: 560, height: 360, pad: 5,
    orders: [
      {id:'Banner', w:270, h:130, qty:2, rotate:false, rush:true},
      {id:'Square', w:150, h:150, qty:1, rotate:false, rush:false},
      {id:'Number', w:90, h:130, qty:3, rotate:true, rush:false},
      {id:'Label', w:110, h:50, qty:3, rotate:true, rush:false}
    ]
  },
  {
    id:'jade', name:'Jade green', color:'#09796b',
    width:500, height:400, pad:5,
    orders:[
      {id:'Door', w:170, h:110, qty:2, rotate:false, rush:true},
      {id:'Strip', w:70, h:230, qty:2, rotate:true, rush:false},
      {id:'Logo', w:110, h:110, qty:2, rotate:false, rush:false}
    ]
  }
];

function generator(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function renderSample(id, width, height) {
  const sheet = samples.find(s => s.id === id);
  if (!sheet) throw new Error('Unknown sample.');
  const seed = samples.indexOf(sheet) + 27;
  const rand = generator(seed), data = new Uint8ClampedArray(width * height * 4);
  const base = [1,3,5].map(start => parseInt(sheet.color.slice(start,start + 2), 16));
  const texture = Array.from({length: 128 * 128}, () => rand() - .5);
  const tex = (x, y) => texture[((y & 127) << 7) + (x & 127)];
  function noise(x, y) {
    const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j;
    return (1-b)*((1-a)*tex(i,j) + a*tex(i+1,j)) + b*((1-a)*tex(i,j+1) + a*tex(i+1,j+1));
  }
  function mix(x, y, rgb, opacity) {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const i = 4*(y*width+x);
    for (let c=0;c<3;c++) data[i+c] += (rgb[c]-data[i+c])*opacity;
  }
  for (let y=0; y<height; y++) {
    for (let x=0; x<width; x++) {
      const i = 4*(y*width+x), u=x/width, v=y/height;
      const tone = (1-u-v)*8 + noise(u*7,v*4)*7 + noise(u*14,v*90)*4
        + (rand()-.5)*9 + (rand()-.5)*4 + 5*Math.cos(9*u+5*v);
      for (let c=0;c<3;c++) data[i+c] = base[c] + tone;
      data[i+3] = 255;
    }
  }
  const liner = [243,239,219], shade = [12,27,49];
  function tear(cx,cy,rx,ry,angle) {
    const r = Math.max(rx,ry)*1.55, cos=Math.cos(angle), sin=Math.sin(angle);
    for (let y=Math.floor((cy-r)*height);y<(cy+r)*height;y++) {
      for (let x=Math.floor((cx-r)*width);x<(cx+r)*width;x++) {
        const u = x/width - cx, v = y/height - cy;
        const a=(u*cos-v*sin)/rx, b=(v*cos+u*sin)/ry;
        const d=Math.sqrt(a*a+b*b)+.39*noise(a*2,b*2)+.14*noise(x*.29,y*.25)+.09*(rand()-.5);
        if (d < .86) mix(x,y,liner,.82+rand()*.18);
        else if (d < 1) mix(x,y, b < 0 ? shade : liner,.42+rand()*.4);
        else if (d < 1.13) mix(x,y, shade,(1.13-d)*1.8);
      }
    }
  }
  function score(x0,y0,x1,y1,r=1) {
    const n = Math.ceil(Math.max(Math.abs(x1-x0)*width,Math.abs(y1-y0)*height));
    for(let k=0;k<n;k++) {
      const t=k/n, u=x0+(x1-x0)*t, v=y0+(y1-y0)*t;
      const x = Math.round(u * width + noise(t*6,2)*1.3);
      const y = Math.round(v * height + noise(t*6,3)*1.7);
      const a=.24+.46*Math.sin(t*Math.PI)+rand()*.16;
      mix(x,y+1,shade,a*.58);
      mix(x,y,liner,a);
      if (r>1) mix(x+1,y,liner,a*.65);
    }
  }
  if (id==='cobalt') {
    tear(.67,.21,.052,.065,.55);
    tear(.73,.175,.017,.024,-.2);
    tear(.13,.865,.082,.048,-.58);
    tear(.095,.83,.043,.028,.56);
    tear(.93,.64,.03,.1,.2);
    score(.246,.515,.43,.375,2);
    score(.262,.516,.341,.456);
    score(.367,.421,.402,.395);
  } else if (id==='citrus') {
    tear(.52,.58,.08,.11,-.8);
    tear(.218,.25,.033,.064,.2);
    tear(.275,.225,.012,.034,.24);
    tear(.902,.205,.068,.102,.2);
    tear(.11,.87,.044,.064,.57);
    score(.68,.798,.92,.656,2);
    score(.725,.776,.82,.722);
    score(.36,.3,.48,.57);
  } else {
    tear(.08,.105,.14,.081,-.66);
    tear(.075,.187,.074,.029,-.4);
    tear(.63,.835,.048,.08,.86);
  }
  return data;
}
