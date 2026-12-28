import { run } from './engine.mjs';

self.onmessage = ({data}) => {
  try {
    const report=run(data.config,data.pixels,progress=>self.postMessage({progress}));
    self.postMessage({report});
  } catch (err) {
    self.postMessage({error:err.message || 'Planning stopped.'});
  }
};
