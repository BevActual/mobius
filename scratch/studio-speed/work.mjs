// The made-up work run.mjs opens.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const example = (desktop, name) => fs.readFileSync(path.join(desktop, 'src', 'examples', name));
export const cameraFile = (desktop) => example(desktop, 'rangefinder-camera.json');
export const houseFile = (desktop) => example(desktop, 'house-above-the-bay.json');

export function notebookFile() {
  const code = (id, source) => ({ id, cell_type: 'code', metadata: {}, execution_count: null, outputs: [], source });
  return JSON.stringify({
    cells: [
      code('setup', 'import numpy as np\nimport matplotlib.pyplot as plt'),
      code('numbers', 'angle = 137.5   # degrees between seeds, 130 to 145\nseeds = 1400    # seeds in the flower, 100 to 3000'),
      code('draw', "n = np.arange(seeds)\nr, turn = np.sqrt(n / seeds), np.radians(angle) * n\nfig, ax = plt.subplots(figsize=(7, 7))\nax.scatter(r * np.cos(turn), r * np.sin(turn), s=36 * (0.25 + r), c=r, lw=0)\nax.set_title(f'{angle:.1f}'), ax.axis('off')\nplt.show()"),
    ],
    metadata: { kernelspec: { name: 'python3', display_name: 'Python 3', language: 'python' }, language_info: { name: 'python' } },
    nbformat: 4, nbformat_minor: 5,
  }, null, 1);
}

/** A bay under an evening sky, in OpenRaster: enough in it for a painting to have something to follow. */
export function pictureFile(w, h) {
  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h, hill = 0.46 - 0.12 * Math.sin(u * 5) - 0.03 * Math.sin(u * 23), sun = Math.exp(-((u - 0.68) ** 2 + (v - 0.3) ** 2) * 60);
      const wave = Math.sin(v * 260 + Math.sin(u * 30) * 2) * 14;
      const c = v < Math.min(hill, 0.55) ? [90 + 150 * v + 120 * sun, 110 + 90 * v + 90 * sun, 170 - 60 * v + 20 * sun]
        : v < 0.55 ? [50 + 60 * u, 70 + 30 * Math.sin(u * 40 + v * 60), 60] : [40 + 90 * sun + wave, 95 + 50 * (1 - v) + wave, 125 + wave];
      const i = y * (w * 3 + 1) + 1 + x * 3;
      for (let k = 0; k < 3; k++) rows[i + k] = Math.max(0, Math.min(255, c[k]));
    }
  }
  const chunk = (type, body) => { const b = Buffer.concat([Buffer.from(type), body]), out = Buffer.alloc(b.length + 8); out.writeUInt32BE(body.length, 0); b.copy(out, 4); out.writeUInt32BE(zlib.crc32(b), b.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows, { level: 3 })), chunk('IEND', Buffer.alloc(0))]);
  return zip([
    ['mimetype', Buffer.from('image/openraster')],
    ['stack.xml', Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n<image version="0.0.3" w="${w}" h="${h}"><stack><layer name="Bay" src="data/layer0.png" x="0" y="0" opacity="1" visibility="visible" composite-op="svg:src-over"/></stack></image>`)],
    ['data/layer0.png', png], ['mergedimage.png', png], ['Thumbnails/thumbnail.png', png],
  ]);
}

function zip(files) {
  const parts = [], list = [];
  let at = 0;
  for (const [name, body] of files) {
    const n = Buffer.from(name), h = Buffer.alloc(30), c = Buffer.alloc(46), crc = zlib.crc32(body);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(body.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(body.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, body); list.push(c, n); at += 30 + n.length + body.length;
  }
  const dir = Buffer.concat(list), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}
