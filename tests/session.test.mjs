import test from 'node:test';
import assert from 'node:assert/strict';
import { createJob } from '../web/src/session.mjs';

// Fault injection only. The normal path is also exercised with a real
// browser worker in the standalone-build check.
function installWorker(t) {
  const original=Object.getOwnPropertyDescriptor(globalThis,'Worker');
  const live=[];
  globalThis.Worker=class {
    constructor(){ this.closed=0; live.push(this); }
    postMessage(data,transfers){ this.message=structuredClone(data,{transfer:transfers}); }
    terminate(){ this.closed++; }
  };
  t.after(()=>{
    if (original) Object.defineProperty(globalThis,'Worker',original);
    else delete globalThis.Worker;
  });
  return live;
}

test('timeout terminates an unresponsive worker and discards any late response',async t=>{
  const live=installWorker(t), progress=[];
  const pixels=new Uint8ClampedArray([32,64,96,255]);
  const job=createJob({},pixels,x=>progress.push(x),8);
  assert.equal(pixels.length,4);
  assert.deepEqual(live[0].message.pixels,pixels);
  await assert.rejects(job.promise,/time limit/);
  live[0].onmessage({data:{progress:{stage:'audit'}}});
  assert.deepEqual(progress,[]);
  assert.equal(live[0].closed,1);
});

test('cancelled revisions cannot supply a late result to a fresh job',async t=>{
  const live=installWorker(t);
  const fresh=()=>createJob({},new Uint8ClampedArray(4),()=>{},500);
  const a=fresh();
  a.cancel();
  const b=fresh();
  live[0].onmessage({data:{report:'old'}});
  live[1].onmessage({data:{report:'new'}});
  await assert.rejects(a.promise,/cancelled/);
  assert.equal(await b.promise,'new');
  assert.deepEqual(live.map(w=>w.closed),[1,1]);
});

test('worker crash, unreadable response and empty tool output withhold the plan',async t=>{
  const live=installWorker(t);
  for (const [handler,data,reason] of [
    ['onerror',{preventDefault(){}},/worker stopped/],
    ['onmessageerror',{},/could not read/],
    ['onmessage',{data:{}},/no usable result/],
    ['onmessage',{data:{error:'invalid pixels'}},/invalid pixels/]
  ]) {
    const task=createJob({},new Uint8ClampedArray(4),()=>{},500);
    live.at(-1)[handler](data);
    await assert.rejects(task.promise,reason);
    assert.equal(live.at(-1).closed,1);
  }
});
