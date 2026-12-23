// A mail server for trying Mobius's Mail on one computer, with made-up mail only. It listens on 127.0.0.1, so nothing
// outside this computer can reach it, and it never sends anything anywhere: what Mobius "sends" is only kept and shown.
// Mobius talks to it without TLS only when it is started with MOBIUS_TEST=1.
//
//   node mail-test-server.mjs [--imap 1143] [--smtp 1025] [--control 1080]
//
// Commands, typed here or sent from another window (curl "http://127.0.0.1:1080/new?subject=Hello"):
//   new [subject]   a message comes into the inbox
//   status          connections open, who is waiting (IDLE), what is in Sent
//   drop            cut every connection
//   refuse / accept turn new connections away, or take them again
//   silent / speak  keep connections open but say nothing (as a network that went dead), or answer new ones again
//   sent            the messages sent and kept in Sent
//   quit
import http from 'node:http';
import net from 'node:net';
import readline from 'node:readline';

const flag = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? Number(process.argv[i + 1]) : fallback; };
const PORTS = { imap: flag('imap', 1143), smtp: flag('smtp', 1025), control: flag('control', 1080) };
const EMAIL = 'ana@example.com';
const PASSWORD = 'app-pass';

const stamp = () => new Date().toTimeString().slice(0, 8);
const log = (...said) => console.log(stamp(), ...said);
const PEOPLE = [['Rui Almeida', 'rui@example.com'], ['Mei Tanaka', 'mei@example.com'], ['Sam Okafor', 'sam@example.com']];
let nextUid = 1;
const boxes = { INBOX: [], Sent: [], Drafts: [], Trash: [], Archive: [] };
const uidNext = () => nextUid++;

function put(box, raw, flags = []) {
  const message = { uid: uidNext(), flags: new Set(flags), raw: Buffer.from(raw, 'utf8'), at: new Date() };
  boxes[box].push(message);
  tell(box);
  return message;
}
function newMail(subject) {
  const [name, email] = PEOPLE[nextUid % PEOPLE.length];
  const said = subject || `Test message ${nextUid}`;
  put('INBOX', `From: ${name} <${email}>\r\nTo: Ana <${EMAIL}>\r\nSubject: ${said}\r\nMessage-ID: <made-up-${nextUid}-${Date.now()}@example.com>\r\nDate: ${new Date().toUTCString().replace('GMT', '+0000')}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nHi Ana,\r\n\r\nThis is made-up mail, put here at ${stamp()}.\r\n\r\n${name}\r\n`);
  return said;
}

let silent = false;
let refusing = false;
const imapOpen = new Set();
const smtpOpen = new Set();
let served = 0;

/** Says how many messages a mailbox holds to every connection waiting on it. */
function tell(box) {
  for (const c of imapOpen) if (c.idle && !c.dead && c.box === box) c.say(`* ${boxes[box].length} EXISTS\r\n`);
}

const quoted = (text) => [...text.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(.)/g, '$1'));
const boxNamed = (command) => {
  const name = quoted(command)[0] ?? command.trim().split(' ').pop() ?? '';
  return Object.keys(boxes).find((b) => b.toLowerCase() === name.toLowerCase());
};
/** The messages a UID set names: "3", "3,5", "4:9", "7:*". */
function inSet(list, set) {
  const last = list.at(-1)?.uid ?? 0;
  const ranges = set.split(',').map((r) => { const [a, b = a] = r.split(':').map((n) => (n === '*' ? last : Number(n))); return [Math.min(a, b), Math.max(a, b)]; });
  return list.filter((m) => ranges.some(([a, b]) => m.uid >= a && m.uid <= b));
}

const imap = net.createServer((socket) => {
  if (refusing) { socket.destroy(); return; }
  const me = { n: ++served, socket, box: 'INBOX', idle: null, dead: false, say: (s) => { if (!silent && !me.dead && !socket.destroyed) socket.write(s); } };
  imapOpen.add(me);
  log(`imap #${me.n} connected (${imapOpen.size} open)`);
  me.say('* OK Mobius mail test ready\r\n');
  let buffer = Buffer.alloc(0);
  let coming = null;
  let signedIn = false;
  const run = (line) => {
    if (me.idle) { if (line.toUpperCase() === 'DONE') { me.say(`${me.idle} OK done\r\n`); me.idle = null; log(`imap #${me.n} stopped waiting`); } return; }
    const space = line.indexOf(' ');
    const tag = space < 0 ? line : line.slice(0, space);
    const command = space < 0 ? '' : line.slice(space + 1);
    const upper = command.toUpperCase();
    const ok = (before = '', said = 'done') => me.say(`${before}${tag} OK ${said}\r\n`);
    const list = boxes[me.box];
    if (upper === 'CAPABILITY') return ok('* CAPABILITY IMAP4rev1 IDLE\r\n');
    if (upper === 'NOOP') return ok();
    if (upper.startsWith('LOGOUT')) { ok('* BYE\r\n'); socket.end(); return undefined; }
    if (upper.startsWith('LOGIN')) {
      signedIn = quoted(command).at(-1) === PASSWORD || command.endsWith(` ${PASSWORD}`);
      return signedIn ? ok('', 'logged in') : me.say(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials\r\n`);
    }
    if (!signedIn) return me.say(`${tag} NO log in first\r\n`);
    if (upper === 'IDLE') { me.idle = tag; log(`imap #${me.n} is waiting for mail (IDLE)`); return me.say('+ idling\r\n'); }
    if (upper.startsWith('LIST')) return ok(['INBOX', 'Sent', 'Drafts', 'Trash', 'Archive'].map((b) => `* LIST (\\HasNoChildren${b === 'INBOX' ? '' : ` \\${b}`}) "/" "${b}"\r\n`).join(''));
    if (upper.startsWith('EXAMINE') || upper.startsWith('SELECT')) {
      const box = boxNamed(command);
      if (!box) return me.say(`${tag} NO no such mailbox\r\n`);
      me.box = box;
      return ok(`* ${boxes[box].length} EXISTS\r\n* OK [UIDVALIDITY 7] ok\r\n* OK [UIDNEXT ${nextUid}] ok\r\n`);
    }
    if (upper.startsWith('APPEND')) {
      const size = Number(/\{(\d+)\+?\}$/.exec(command)?.[1] ?? 0);
      const box = boxNamed(command.replace(/\s*\{\d+\+?\}$/, ''));
      coming = { tag, size, box: box ?? 'Drafts', flags: /\(([^)]*)\)/.exec(command)?.[1].split(' ').filter(Boolean) ?? [] };
      return me.say('+ go ahead\r\n');
    }
    if (upper.startsWith('UID SEARCH HEADER')) { const id = quoted(command).at(-1) ?? '?'; return ok(`* SEARCH ${list.filter((m) => m.raw.includes(id)).map((m) => m.uid).join(' ')}\r\n`); }
    if (upper.startsWith('UID SEARCH')) {
      const set = /UID ([\d:*,]+)/i.exec(command.slice('UID SEARCH'.length))?.[1];
      return ok(`* SEARCH ${(set ? inSet(list, set) : list).map((m) => m.uid).join(' ')}\r\n`);
    }
    if (upper.startsWith('UID FETCH')) {
      const parts = inSet(list, command.split(' ')[2]).flatMap((m) => {
        const head = `* ${list.indexOf(m) + 1} FETCH (UID ${m.uid} FLAGS (${[...m.flags].join(' ')})`;
        if (!upper.includes('BODY')) return [Buffer.from(`${head})\r\n`)];
        const day = `${String(m.at.getUTCDate()).padStart(2, '0')}-${m.at.toUTCString().slice(8, 11)}-${m.at.getUTCFullYear()} ${m.at.toISOString().slice(11, 19)} +0000`;
        return [Buffer.from(`${head} INTERNALDATE "${day}" BODY[] {${m.raw.length}}\r\n`), m.raw, Buffer.from(')\r\n')];
      });
      return me.say(Buffer.concat([...parts, Buffer.from(`${tag} OK done\r\n`)]));
    }
    if (upper.startsWith('UID STORE')) {
      const flags = /\(([^)]*)\)/.exec(command)?.[1].split(' ').filter(Boolean) ?? [];
      for (const m of inSet(list, command.split(' ')[2])) for (const f of flags) if (command.includes('-FLAGS')) m.flags.delete(f); else m.flags.add(f);
      return ok();
    }
    if (upper.startsWith('UID MOVE') || upper.startsWith('UID COPY')) {
      const to = boxNamed(command);
      if (!to) return me.say(`${tag} NO [TRYCREATE] no such mailbox\r\n`);
      const moved = inSet(list, command.split(' ')[2]);
      for (const m of moved) put(to, m.raw, [...m.flags]);
      if (upper.startsWith('UID MOVE')) boxes[me.box] = list.filter((m) => !moved.includes(m));
      return ok();
    }
    if (upper.includes('EXPUNGE')) { boxes[me.box] = list.filter((m) => !m.flags.has('\\Deleted')); return ok(); }
    if (upper.startsWith('CREATE')) return ok();
    log(`imap #${me.n} did not know: ${command.split(' ')[0]}`);
    return me.say(`${tag} BAD what\r\n`);
  };
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      if (coming) {
        if (buffer.length < coming.size + 2) return;
        put(coming.box, buffer.subarray(0, coming.size), coming.flags);
        log(`kept a message in ${coming.box}`);
        buffer = buffer.subarray(coming.size + 2);
        me.say(`${coming.tag} OK appended\r\n`);
        coming = null;
      }
      const end = buffer.indexOf('\r\n');
      if (end < 0) return;
      const line = buffer.subarray(0, end).toString('utf8');
      buffer = buffer.subarray(end + 2);
      run(line);
    }
  });
  socket.on('error', () => {});
  socket.on('close', () => { imapOpen.delete(me); log(`imap #${me.n} closed (${imapOpen.size} open)`); });
});

const smtpSent = [];
const smtp = net.createServer((socket) => {
  if (refusing) { socket.destroy(); return; }
  smtpOpen.add(socket);
  const say = (s) => { if (!silent && !socket.destroyed) socket.write(s); };
  say('220 Mobius mail test ready\r\n');
  let data = null;
  let buffer = '';
  socket.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let at;
    while ((at = buffer.indexOf('\r\n')) >= 0) {
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 2);
      if (data) {
        if (line === '.') { smtpSent.push(data.join('\r\n')); log(`took a message to send: ${/^Subject: (.*)$/mi.exec(smtpSent.at(-1))?.[1] ?? '(no subject)'}`); data = null; say('250 queued\r\n'); } else data.push(line.startsWith('..') ? line.slice(1) : line);
        continue;
      }
      const upper = line.toUpperCase();
      if (upper.startsWith('EHLO') || upper.startsWith('HELO')) say('250-mobius-mail-test\r\n250 AUTH PLAIN LOGIN\r\n');
      else if (upper.startsWith('AUTH PLAIN')) say(Buffer.from(line.split(' ')[2] ?? '', 'base64').toString('utf8').endsWith(`\u0000${PASSWORD}`) ? '235 ok\r\n' : '535 no\r\n');
      else if (/^(MAIL FROM|RCPT TO|RSET|NOOP)/.test(upper)) say('250 ok\r\n');
      else if (upper === 'DATA') { data = []; say('354 go\r\n'); }
      else if (upper === 'QUIT') { say('221 bye\r\n'); socket.end(); }
      else say('502 what\r\n');
    }
  });
  socket.on('error', () => {});
  socket.on('close', () => smtpOpen.delete(socket));
});

const subjects = (list) => list.map((raw) => `  ${/^Subject: (.*)$/mi.exec(raw.toString('utf8'))?.[1]?.trim() ?? '(no subject)'}`).join('\n');
function command(line) {
  const [word, ...rest] = line.trim().split(' ');
  switch (word) {
    case '': return '';
    case 'new': return `new mail: “${newMail(rest.join(' '))}”, ${[...imapOpen].filter((c) => c.idle && !c.dead).length} waiting`;
    case 'status': return `connections: ${imapOpen.size} IMAP (${[...imapOpen].filter((c) => c.idle && !c.dead).length} waiting for mail), ${smtpOpen.size} SMTP. Inbox ${boxes.INBOX.length}, Sent ${boxes.Sent.length}, Drafts ${boxes.Drafts.length}, handed over to send ${smtpSent.length}.${silent ? ' SILENT.' : ''}${refusing ? ' REFUSING.' : ''}`;
    case 'drop': { const n = imapOpen.size + smtpOpen.size; for (const c of imapOpen) c.socket.destroy(); for (const s of smtpOpen) s.destroy(); return `cut ${n} connections`; }
    case 'refuse': refusing = true; return 'turning new connections away';
    case 'accept': refusing = false; return 'taking connections';
    // The connections there are never speak again, as after a network change; new ones do once told to.
    case 'silent': silent = true; for (const c of imapOpen) c.dead = true; return 'connections stay open, nothing is said on them';
    case 'speak': silent = false; return 'answering again';
    case 'sent': return `Handed over to send (${smtpSent.length}):\n${subjects(smtpSent)}\nIn the server's Sent (${boxes.Sent.length}):\n${subjects(boxes.Sent.map((m) => m.raw))}`;
    case 'quit': process.exit(0);
    default: return 'new [subject], status, drop, refuse, accept, silent, speak, sent, quit';
  }
}

const control = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  const said = command(`${url.pathname.slice(1)} ${url.searchParams.get('subject') ?? ''}`) || command('help');
  log(`> ${said}`);
  res.setHeader('content-type', 'text/plain; charset=utf-8');
  res.end(`${said}\n`);
});

newMail('Terrace for the 13th');
newMail('Notes from Tuesday');
imap.listen(PORTS.imap, '127.0.0.1');
smtp.listen(PORTS.smtp, '127.0.0.1');
control.listen(PORTS.control, '127.0.0.1');
log(`IMAP 127.0.0.1:${PORTS.imap}, SMTP 127.0.0.1:${PORTS.smtp}, commands http://127.0.0.1:${PORTS.control}/status`);
log(`Sign in as ${EMAIL} with the app password ${PASSWORD}`);
if (process.stdin.isTTY) readline.createInterface({ input: process.stdin }).on('line', (line) => { const said = command(line); if (said) log(said); });
