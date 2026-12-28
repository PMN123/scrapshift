// A worker owns one immutable request. No singleton worker can retain an
// old pixel buffer, a stale frontier or the previous customer's cut list.
export function createJob(config, pixels, onProgress, timeout=9000) {
  let worker, url, timer, closed=false, abort;
  function cleanup() {
    clearTimeout(timer);
    worker?.terminate();
    if (url) URL.revokeObjectURL(url);
    closed=true;
  }
  const promise=new Promise((resolve,reject)=>{
    abort=message=>{
      if (closed) return;
      cleanup();
      reject(new Error(message));
    };
    try {
      if (typeof packagedWorker!=='undefined') {
        url=URL.createObjectURL(new Blob([packagedWorker],{type:'text/javascript'}));
        worker=new Worker(url,{name:'scrapshift-planner'});
      } else {
        worker=new Worker(new URL('./worker.mjs',import.meta.url),{name:'scrapshift-planner',type:'module'});
      }
      timer=setTimeout(()=>abort('Planning exceeded its time limit. Try a smaller cut list.'),timeout);
      worker.onmessage=({data})=>{
        if (closed) return;
        if (data?.progress) return onProgress(data.progress);
        if (data?.error) return abort(data.error);
        if (!data?.report) return abort('The planner returned no usable result.');
        cleanup();
        resolve(data.report);
      };
      worker.onerror=e=>{
        e.preventDefault();
        abort('The planning worker stopped. Try again in a current browser with workers enabled.');
      };
      worker.onmessageerror=()=>abort('The planner could not read the request.');
      const copy=pixels.slice();
      worker.postMessage({config,pixels:copy},[copy.buffer]);
    } catch {
      abort('Could not start the planning worker. Try the standalone file or a local web server.');
    }
  });
  return {promise,cancel:()=>abort('Planning cancelled.')};
}
