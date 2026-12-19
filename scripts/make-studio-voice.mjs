// Makes Mobius's Studio voice (MOSS "c48") from the public 8-bit files. Node only, no packages.
//   node make-studio-voice.mjs <moss-tts-local-1.5-q8_0.gguf> <moss-tts-local-1.5-q8_0.extras.gguf> <out folder>
// The same input gives the same bytes: tensors keep their order, settings are copied as they are (only the main file's
// general.file_type changes, to 2, Q4_0), and every gap is zeros.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const F32 = 0, F16 = 1, Q4_0 = 2, Q8_0 = 8, IQ1_S = 19;
const bytes = (type, n) => ({ [F32]: n * 4, [F16]: n * 2, [Q4_0]: (n / 32) * 18, [Q8_0]: (n / 32) * 34, [IQ1_S]: (n / 256) * 50 })[type];

const halfToFloat = new Float32Array(65536);
for (let h = 0; h < 65536; h++) {
  const e = (h >> 10) & 31, m = h & 1023;
  halfToFloat[h] = (h & 0x8000 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + m / 1024) : (2 ** -14 * m) / 1024);
}
const f32 = new Float32Array(1), i32 = new Int32Array(f32.buffer);
function toHalf(v) {
  f32[0] = v;
  const x = i32[0], s = (x >>> 16) & 0x8000;
  let e = ((x >>> 23) & 255) - 112, m = x & 0x7fffff;
  if (e <= 0) {
    if (e < -10) return s;
    m |= 0x800000;
    const sh = 14 - e;
    return s | ((m + (1 << (sh - 1))) >> sh);
  }
  if (e >= 31) return s | 0x7bff;
  return (s | (e << 10) | (m >> 13)) + ((m >> 12) & 1);
}

// 32 values to Q4_0: the scale, of six tried, with the least squared error. `unit` is what one step of x is worth.
const TRY = [-8, -7.6, -7.2, 8, 7.6, 7.2];
function toQ4(x, unit, out, d) {
  let mx = 0;
  for (let i = 0; i < 32; i++) if (Math.abs(x[i]) > Math.abs(mx)) mx = x[i];
  if (!mx) { out.writeUInt16LE(0, d); out.fill(0x88, d + 2, d + 18); return; }
  let best = Infinity, step = 0;
  for (const k of TRY) {
    const s = mx / k;
    let e = 0;
    for (let i = 0; i < 32; i++) {
      let v = Math.round(x[i] / s);
      v = v > 7 ? 7 : v < -8 ? -8 : v;
      const z = x[i] - v * s;
      e += z * z;
    }
    if (e < best) { best = e; step = s; }
  }
  out.writeUInt16LE(toHalf(unit * step), d);
  const q = (v) => { const r = Math.round(v / step); return (r > 7 ? 7 : r < -8 ? -8 : r) + 8; };
  for (let i = 0; i < 16; i++) out[d + 2 + i] = q(x[i]) | (q(x[16 + i]) << 4);
}
function toQ8(x, out, d) {
  let mx = 0;
  for (let i = 0; i < 32; i++) mx = Math.max(mx, Math.abs(x[i]));
  const h = toHalf(mx / 127), step = halfToFloat[h] || 1;
  out.writeUInt16LE(h, d);
  for (let i = 0; i < 32; i++) out.writeInt8(Math.max(-127, Math.min(127, Math.round(x[i] / step))), d + 2 + i);
}

function readHeader(fd) {
  const b = Buffer.alloc(64 << 20);
  fs.readSync(fd, b, 0, b.length, 0);
  if (b.toString('latin1', 0, 4) !== 'GGUF' || b.readUInt32LE(4) !== 3) throw Error('not a GGUF version 3 file');
  let p = 8;
  const u32 = () => ((p += 4), b.readUInt32LE(p - 4)), u64 = () => ((p += 8), Number(b.readBigUInt64LE(p - 8)));
  const str = () => { const n = u64(); p += n; return b.toString('utf8', p - n, p); };
  const size = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
  const skip = (t) => {
    if (t === 8) str();
    else if (t === 9) { const e = u32(), n = u64(); if (e === 8) for (let i = 0; i < n; i++) str(); else p += size[e] * n; }
    else p += size[t];
  };
  const tensors = u64(), settings = u64();
  let align = 32, fileType = 0;
  for (let i = 0; i < settings; i++) {
    const key = str(), t = u32();
    if (key === 'general.alignment') align = b.readUInt32LE(p);
    if (key === 'general.file_type') fileType = p;
    skip(t);
  }
  const head = Buffer.from(b.subarray(0, p)), list = [];
  for (let i = 0; i < tensors; i++) {
    const name = str(), dims = u32(), ne = [];
    for (let j = 0; j < dims; j++) ne.push(u64());
    list.push({ name, ne, type: u32(), at: u64() });
  }
  return { head, list, align, fileType, data: Math.ceil(p / align) * align };
}

function make(source, target, typeFor, { fileType, add = [] } = {}) {
  const from = fs.openSync(source), g = readHeader(from);
  const up = (n) => Math.ceil(n / g.align) * g.align;
  const all = [...g.list.map((t) => ({ ...t, to: typeFor(t) ?? t.type })), ...add.map((t) => ({ ...t, to: t.type, zeros: true }))];
  if (fileType !== undefined && g.fileType) g.head.writeUInt32LE(fileType, g.fileType);
  g.head.writeBigUInt64LE(BigInt(all.length), 8);
  const parts = [g.head];
  const w32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); parts.push(b); };
  const w64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); parts.push(b); };
  let end = 0;
  for (const t of all) {
    t.n = t.ne.reduce((a, b) => a * b, 1);
    t.put = end;
    const size = bytes(t.to, t.n);
    if (!Number.isInteger(size) || (!t.zeros && !Number.isInteger(bytes(t.type, t.n)))) throw Error(`${t.name}: a type or shape this can't write`);
    end = up(end + size);
    w64(Buffer.byteLength(t.name)); parts.push(Buffer.from(t.name)); w32(t.ne.length); t.ne.forEach(w64); w32(t.to); w64(t.put);
  }
  const header = Buffer.concat(parts), start = up(header.length);
  const to = fs.openSync(target, 'wx');
  fs.writeSync(to, header, 0, header.length, 0);
  const x = new Float64Array(32);
  for (const t of all) {
    if (t.zeros) continue;
    const block = t.type === Q8_0 ? 34 : 64, made = t.to === Q4_0 ? 18 : 34, chunk = block * 65536, buf = Buffer.alloc(chunk), size = bytes(t.type, t.n);
    for (let p = 0; p < size; p += chunk) {
      const n = Math.min(chunk, size - p);
      if (fs.readSync(from, buf, 0, n, g.data + t.at + p) !== n) throw Error(`${t.name}: the file ends early`);
      if (t.to === t.type) { fs.writeSync(to, buf, 0, n, start + t.put + p); continue; }
      const out = Buffer.alloc((n / block) * made);
      for (let b = 0; b < n / block; b++) {
        if (t.type === Q8_0 && t.to === Q4_0) {
          for (let i = 0; i < 32; i++) x[i] = buf.readInt8(b * 34 + 2 + i);
          const unit = halfToFloat[buf.readUInt16LE(b * 34)];
          toQ4(x, unit, out, b * 18);
          // A block of zeros keeps a zero scale.
        } else if (t.type === F16) {
          for (let i = 0; i < 32; i++) x[i] = halfToFloat[buf.readUInt16LE(b * 64 + i * 2)];
          if (t.to === Q4_0) toQ4(x, 1, out, b * 18); else toQ8(x, out, b * 34);
        } else throw Error(`${t.name}: no way from type ${t.type} to ${t.to}`);
      }
      fs.writeSync(to, out, 0, out.length, start + t.put + (p / block) * made);
    }
  }
  fs.ftruncateSync(to, start + end);
  fs.closeSync(to);
  fs.closeSync(from);
}

const sha256 = (file) => new Promise((done, fail) => { const h = createHash('sha256'); fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => done(h.digest('hex'))).on('error', fail); });
const check = async (file, want) => { const got = await sha256(file); if (got !== want) throw Error(`${file}: sha256 ${got}, expected ${want}`); console.log('ok', path.basename(file), fs.statSync(file).size, got); };

const [main, extras, folder] = process.argv.slice(2);
if (!folder) throw Error('usage: make-studio-voice.mjs <q8_0.gguf> <q8_0.extras.gguf> <out folder>');
await check(main, '71d19fe18e443749b72cdb1ab0575797676017393d37eaef6898eb791bba4069');
await check(extras, '687fec93e8e3a2bcc4c973444cbec41f88387bd1f297678dde093324e03090e6');
fs.mkdirSync(folder, { recursive: true });
// The language part at 4 bits. output.weight is blank: the program works out these scores but never reads them for this model.
make(main, path.join(folder, 'c48.gguf'), (t) => (t.type === Q8_0 ? Q4_0 : null), { fileType: 2, add: [{ name: 'output.weight', ne: [2560, 151936], type: IQ1_S }] });
// The sound codec: what listens to a voice at 4 bits, what makes the sound at 8.
const large = (t) => t.ne.length === 2 && t.ne[0] % 32 === 0 && /^moss\.codec\.(enc|dec)\./.test(t.name);
make(extras, path.join(folder, 'c48.extras.gguf'), (t) => (large(t) ? (t.name.includes('.enc.') ? Q4_0 : Q8_0) : null));
await check(path.join(folder, 'c48.gguf'), 'ff7a9e2ec84e22569eb865bd0f11bc59ad80873a6befab3e211ea8ea7bf75a77');
await check(path.join(folder, 'c48.extras.gguf'), '11cf0d6fca0828d6b2e8366cf4321e4197a83740c8b6db89b48088085b449c79');
