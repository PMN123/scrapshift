// A deliberately small, fail-closed packer for this project's controlled
// module subset. No package install, dynamic code evaluation, or CDN needed.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const source=new URL('../web/',import.meta.url);
const load=path=>readFile(new URL(path,source),'utf8');
const target=new URL('../dist/', import.meta.url);

async function pack(entry) {
  const seen=new Set(), active=new Set();
  let code='const modules = Object.create(null);\n';
  async function visit(name) {
    if (active.has(name)) throw new Error('Cyclic imports in '+name);
    if (seen.has(name)) return;
    active.add(name);
    const file=await load('src/'+name);
    const dependencies=[], exports=[];
    const transformed=file.replace(/^import \{([\w ,]+)\} from '\.\/([\w-]+\.mjs)';$/gm, (_,labels,dependency)=>{
      dependencies.push(dependency);
      return `const {${labels}}=modules['${dependency}'];`;
    }).replace(/^export ((?:async )?function|const|class) (\w+)/gm,(_,kind,label)=>{
      exports.push(label);
      return kind+' '+label;
    });
    if (/^\s*(?:import|export)\s/m.test(transformed) || /<\/script/i.test(transformed)) {
      throw new Error('Unsupported module syntax in '+name);
    }
    for (const dep of dependencies) await visit(dep);
    code+=`\nmodules['${name}']=(()=>{\n${transformed}\nreturn {${exports.join(',')}};\n})();\n`;
    active.delete(name);
    seen.add(name);
  }
  await visit(entry+'.mjs');
  return code;
}
const sha=body=>createHash('sha256').update(body,'utf8').digest('base64');
const worker=await pack('worker');
const script=`const packagedWorker=${JSON.stringify(worker)};\n`+await pack('app');
const style=await load('styles.css');
const icon=Buffer.from(await load('mark.svg')).toString('base64');
const page=(await load('index.html'))
  .replace("script-src 'self'", "script-src 'sha256-"+sha(script)+"'")
  .replace("style-src 'self'", "style-src 'sha256-"+sha(style)+"'")
  .replace("worker-src 'self' blob:", "worker-src blob:")
  .replace('href="./mark.svg"','href="data:image/svg+xml;base64,'+icon+'"')
  .replace('<link rel="stylesheet" href="./styles.css">',()=>'<style>'+style+'</style>')
  .replace('<script type="module" src="./src/app.mjs"></script>',()=>'<script type="module">'+script+'</script>');
if (!page.includes(script) || !page.includes(style) || page.includes('src="./') || page.includes('href="./')) {
  throw new Error('The HTML template did not pack correctly.');
}
await mkdir(target,{recursive:true});
await writeFile(new URL('index.html',target),page);
console.log('Wrote standalone',fileURLToPath(new URL('index.html',target)), Buffer.byteLength(page),'bytes');
