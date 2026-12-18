import fs from 'node:fs';
import path from 'node:path';
import { sampleFiles, samplePdfs } from '../src/bridge/preview-samples';

/** Writes the dev preview's sample content (src/bridge/preview-samples.ts) into a test's workspace, so apps that would
 *  open blank (Money, Forms, Cards, Type, PDF, Notebook, Publish, Board, Rooms, Motion, Scene, CAD, Contacts) show work
 *  in progress. Passwords and Media are left out: their samples live in the preview only (a KeePass vault and media
 *  files on disk are the host's own). */
export async function writeSamples(userData: string, today = new Date()): Promise<void> {
  const workspace = path.join(userData, 'workspace');
  const write = (rel: string, content: string | Uint8Array) => {
    const file = path.join(workspace, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };
  for (const [rel, text] of Object.entries(sampleFiles(today))) write(rel, text);
  for (const [rel, bytes] of Object.entries(await samplePdfs())) write(`pdf/${rel}`, bytes);
}
