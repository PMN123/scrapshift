import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const args=process.argv.slice(2);
const dist=args.includes('--dist');
const port=Number(args.find(a=>/^\d+$/.test(a))??4177);
if (!Number.isInteger(port) || port<0 || port>65535) throw new Error('Choose a valid local port.');
const root=new URL(dist?'../dist/':'../web/',import.meta.url);
const mime={'.html':'text/html','.svg':'image/svg+xml','.mjs':'text/javascript','.css':'text/css'};
const server=createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  if (!['GET','HEAD'].includes(req.method)) return res.writeHead(405).end();
  const path=req.url.split('?')[0];
  const relative=path==='/'?'index.html':path.slice(1);
  if (!/^(index\.html|styles\.css|mark\.svg|src\/[a-z-]+\.mjs)$/.test(relative) ||
      (dist && relative!=='index.html')) return res.writeHead(404).end();
  try {
    const body=await readFile(new URL(relative,root));
    res.writeHead(200,{'Content-Type':mime[extname(relative)]+'; charset=utf-8','Content-Length':body.length});
    res.end(req.method==='HEAD'?undefined:body);
  } catch {
    res.writeHead(404).end('Missing file. Build the site first when using --dist.');
  }
});
server.on('error',err=>{console.error(err.message);process.exitCode=1;});
server.listen(port,'127.0.0.1',()=>{
  console.log('Local preview of',fileURLToPath(root));
  console.log('http://127.0.0.1:'+server.address().port+'/');
});
