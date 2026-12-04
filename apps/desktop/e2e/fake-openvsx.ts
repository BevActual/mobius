import http from 'node:http';

/**
 * A stand-in for Open VSX on this computer: a search, an extension's details, and its .vsix (a zip, stored without
 * compression) holding a package.json and one snippet file.
 */
const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b: Buffer) => {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

export function zip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const fileName = Buffer.from(name);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(fileName.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(fileName.length, 28); entry.writeUInt32LE(offset, 42);
    parts.push(local, fileName, data);
    central.push(entry, fileName);
    offset += local.length + fileName.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

const VSIX = zip({
  'extension/package.json': JSON.stringify({ name: 'lua', displayName: 'Lua Pieces', contributes: { languages: [{ id: 'lua', extensions: ['.lua'], configuration: './language-configuration.json' }], grammars: [{ language: 'lua', scopeName: 'source.lua', path: './syntaxes/lua.tmLanguage.json' }], snippets: [{ language: 'lua', path: './snippets/lua.json' }] } }),
  'extension/syntaxes/lua.tmLanguage.json': JSON.stringify({ scopeName: 'source.lua', patterns: [{ match: '--.*$', name: 'comment.line.double-dash.lua' }, { match: '\\b(local|function|end|return)\\b', name: 'keyword.control.lua' }, { begin: '"', end: '"', name: 'string.quoted.double.lua' }] }),
  'extension/language-configuration.json': JSON.stringify({ comments: { lineComment: '--', blockComment: ['--[[', ']]'] } }),
  'extension/snippets/lua.json': '{\n  // Comments are allowed here, as in VS Code.\n  "Local function": { "prefix": "lfn", "body": ["local function ${1:name}()", "\\t$0", "end"], "description": "A local function" },\n}',
});

export async function startOpenVsx(): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const send = (type: string, body: string | Buffer, status = 200) => { res.writeHead(status, { 'Content-Type': type }); res.end(body); };
    if (url.pathname === '/api/-/search') send('application/json', JSON.stringify({ extensions: url.searchParams.get('query')?.includes('lua') ? [{ namespace: 'acme', name: 'lua', displayName: 'Lua Pieces', description: 'Snippets for Lua', version: '1.2.0', downloadCount: 4200 }] : [] }));
    else if (url.pathname === '/api/acme/lua') send('application/json', JSON.stringify({ namespace: 'acme', name: 'lua', displayName: 'Lua Pieces', version: '1.2.0', description: 'Snippets for Lua', files: { download: `http://127.0.0.1:${(server.address() as { port: number }).port}/files/acme.lua-1.2.0.vsix` } }));
    else if (url.pathname.startsWith('/files/')) send('application/octet-stream', VSIX);
    else send('text/plain', 'not found', 404);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise((resolve) => { server.close(() => resolve()); }) };
}
