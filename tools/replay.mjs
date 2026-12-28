import { readFile, stat } from 'node:fs/promises';
import { replay } from '../web/src/release.mjs';

try {
  const filename=process.argv[2];
  if (!filename) throw new Error('Use node tools/replay.mjs path/to/receipt.json');
  const entry=await stat(filename);
  if (!entry.isFile() || entry.size>1024*1024) throw new Error('Expected a receipt up to 1 MiB.');
  const packet=JSON.parse(await readFile(filename,'utf8'));
  const result=await replay(packet);
  console.log(`Verified ${result.placed} placed, ${result.pending} pending, ${result.area} mm² in ${result.rounds} round(s).`);
  console.log(result.pixelsReplayed
    ? 'Regenerated the sample pixels, matched their digest and reproduced the entire run.'
    : 'Replayed recorded evidence and geometry only. Uploaded pixels were excluded.');
  console.log('Receipt SHA-256', packet.sha256);
} catch (error) {
  console.error('Verification failed.',error.message);
  process.exitCode=1;
}
