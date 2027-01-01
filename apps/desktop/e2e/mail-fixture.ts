import net from 'node:net';
import type { AddressInfo } from 'node:net';

/** Who is still connected to a server here. Mobius waits for new mail on a line of its own, and may be on it as a test
 * ends: a server that is closed waits for everyone to hang up, so `shut` hangs up itself. */
const lines = new WeakMap<net.Server, Set<net.Socket>>();
function held(server: net.Server, socket: net.Socket): void {
  const all = lines.get(server) ?? new Set<net.Socket>();
  lines.set(server, all.add(socket));
  socket.on('close', () => all.delete(socket));
}
const shut = (server: net.Server) => new Promise<void>((done) => {
  server.close(() => done());
  for (const socket of lines.get(server) ?? []) socket.destroy();
});

/** A tiny IMAP server for the tests: one account, an INBOX of the messages given, and a Sent mailbox. */
export interface MailFixture { imapPort: number; smtpPort: number; sent: string[]; /** Every IMAP command the app sent, without its tag. */ commands: string[]; /** The password is another from now on, and who is signed in is put out. */ newPassword: (to: string) => void; close: () => Promise<void> }
export interface FakeMessage { uid: number; flags: string; raw: string; /** Older than what Mobius keeps: only a search finds it. */ old?: boolean }

/** Whether a message meets a search (`FROM "rui" TEXT "lamp" UNSEEN …`), as a mail server reads it. */
function meets(m: FakeMessage, command: string): boolean {
  const head = m.raw.slice(0, m.raw.indexOf('\r\n\r\n')), line = (name: string) => (new RegExp(`^${name}: (.*)$`, 'im').exec(head)?.[1] ?? '').toLowerCase();
  const asked = [...command.matchAll(/(TEXT|FROM|SUBJECT|OR TO) "((?:[^"\\]|\\.)*)"/g)];
  return asked.every(([, key, value]) => (key === 'TEXT' ? m.raw : line(key === 'OR TO' ? 'To' : key!)).toLowerCase().includes(value!.toLowerCase()))
    && (!/ UNSEEN\b/.test(command) || !m.flags.includes('Seen')) && (!/ FLAGGED\b/.test(command) || m.flags.includes('Flagged')) && (!command.includes('multipart/mixed') || head.includes('multipart/mixed'));
}

export async function startMailServers(password: string, messages: FakeMessage[], /** What is in the account's Archive, when it has one. */ archive?: FakeMessage[]): Promise<MailFixture> {
  const sent: string[] = [];
  const commands: string[] = [];
  // What the app put in Sent itself (APPEND), as a mail server keeps it.
  const kept: FakeMessage[] = [];
  const signedIn = new Set<net.Socket>();
  const imap = net.createServer((socket) => {
    held(imap, socket);
    signedIn.add(socket);
    socket.on('error', () => undefined);
    socket.write('* OK fake IMAP ready\r\n');
    let box = 'INBOX';
    let buffer = '';
    // IDLE: says so when the mailbox holds more than it did.
    let idling: { tag: string; watch: NodeJS.Timeout } | null = null;
    socket.on('close', () => { signedIn.delete(socket); if (idling) clearInterval(idling.watch); });
    let coming: { tag: string; size: number } | null = null;
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (coming) {
        if (Buffer.byteLength(buffer) < coming.size + 2) return;
        kept.push({ uid: kept.length + 1, flags: '\\Seen', raw: buffer.slice(0, coming.size) });
        buffer = buffer.slice(coming.size + 2);
        socket.write(`${coming.tag} OK appended\r\n`);
        coming = null;
      }
      let at: number;
      while ((at = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 2);
        if (idling && line === 'DONE') { socket.write(`${idling.tag} OK done\r\n`); clearInterval(idling.watch); idling = null; continue; }
        const [tag, ...rest] = line.split(' ');
        const command = rest.join(' ');
        commands.push(command);
        const upper = command.toUpperCase();
        const list = box === 'INBOX' ? messages : box === 'Archive' ? archive ?? [] : kept;
        if (upper.startsWith('LOGIN')) socket.write(command.includes(`"${password}"`) ? `${tag} OK logged in\r\n` : `${tag} NO [AUTHENTICATIONFAILED] Invalid credentials\r\n`);
        else if (upper === 'CAPABILITY') socket.write(`* CAPABILITY IMAP4rev1 IDLE\r\n${tag} OK done\r\n`);
        else if (upper === 'IDLE') {
          let known = list.length;
          idling = { tag: tag ?? '', watch: setInterval(() => { if (list.length !== known) { known = list.length; socket.write(`* ${known} EXISTS\r\n`); } }, 100) };
          socket.write('+ idling\r\n');
        } else if (upper.startsWith('LIST')) socket.write(`* LIST (\\HasNoChildren) "/" "INBOX"\r\n* LIST (\\HasNoChildren \\Sent) "/" "Sent"\r\n${archive ? '* LIST (\\HasNoChildren \\Archive) "/" "Archive"\r\n' : ''}${tag} OK done\r\n`);
        else if (upper.startsWith('EXAMINE') || upper.startsWith('SELECT')) { box = command.includes('"Sent"') ? 'Sent' : archive && command.includes('"Archive"') ? 'Archive' : 'INBOX'; socket.write(`* ${list.length} EXISTS\r\n* OK [UIDVALIDITY 7] ok\r\n${tag} OK done\r\n`); }
        else if (upper.startsWith('UID SEARCH HEADER')) socket.write(`* SEARCH ${list.filter((m) => m.raw.includes(command.split('"')[1] ?? '?')).map((m) => m.uid).join(' ')}\r\n${tag} OK done\r\n`);
        else if (upper.startsWith('APPEND')) { coming = { tag: tag ?? '', size: Number(/\{(\d+)\}$/.exec(command)?.[1] ?? 0) }; socket.write('+ go ahead\r\n'); }
        else if (upper.startsWith('UID SEARCH')) socket.write(`* SEARCH ${list.filter((m) => (upper.startsWith('UID SEARCH SINCE') ? !m.old : meets(m, command))).map((m) => m.uid).join(' ')}\r\n${tag} OK done\r\n`);
        else if (upper.startsWith('UID FETCH')) {
          const wanted = (command.split(' ')[2] ?? '').split(',').map(Number);
          const parts: Buffer[] = [];
          list.forEach((m, i) => {
            if (!wanted.includes(m.uid)) return;
            const body = Buffer.from(m.raw, 'utf8');
            if (!command.includes('BODY.PEEK[]')) {
              // For a list: the headers, and the start of the words.
              const at = body.indexOf('\r\n\r\n') + 4, head = body.subarray(0, at), words = body.subarray(at, at + 4096);
              parts.push(Buffer.from(`* ${i + 1} FETCH (UID ${m.uid} FLAGS (${m.flags}) INTERNALDATE "08-Nov-2026 09:02:00 +0000" BODYSTRUCTURE ("TEXT" "PLAIN" NIL NIL NIL "7BIT" 1 1) BODY[HEADER] {${head.length}}\r\n`), head, Buffer.from(` BODY[TEXT]<0> {${words.length}}\r\n`), words, Buffer.from(')\r\n'));
              return;
            }
            parts.push(Buffer.from(`* ${i + 1} FETCH (UID ${m.uid} FLAGS (${m.flags}) INTERNALDATE "08-Nov-2026 09:02:00 +0000" BODY[] {${body.length}}\r\n`), body, Buffer.from(')\r\n'));
          });
          parts.push(Buffer.from(`${tag} OK done\r\n`));
          socket.write(Buffer.concat(parts));
        } else if (upper.startsWith('UID MOVE') || upper.startsWith('UID COPY') || upper.startsWith('CREATE') || upper.includes('EXPUNGE')) socket.write(`${tag} OK done\r\n`);
        else if (upper.startsWith('UID STORE')) socket.write(`${tag} OK stored\r\n`);
        else if (upper.startsWith('LOGOUT')) { socket.write(`* BYE\r\n${tag} OK bye\r\n`); socket.end(); }
        else socket.write(`${tag} BAD what\r\n`);
      }
    });
    socket.on('error', () => {});
  });
  const smtp = net.createServer((socket) => {
    held(smtp, socket);
    socket.write('220 fake SMTP ready\r\n');
    let data = false;
    let message = '';
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let at: number;
      while ((at = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 2);
        if (data) {
          if (line === '.') { data = false; sent.push(message); message = ''; socket.write('250 queued\r\n'); } else message += `${line.startsWith('..') ? line.slice(1) : line}\r\n`;
          continue;
        }
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) socket.write('250-fake\r\n250 AUTH PLAIN LOGIN\r\n');
        else if (upper.startsWith('AUTH PLAIN')) socket.write(Buffer.from(line.split(' ')[2] ?? '', 'base64').toString('utf8').endsWith(`\u0000${password}`) ? '235 ok\r\n' : '535 no\r\n');
        else if (upper.startsWith('MAIL FROM') || upper.startsWith('RCPT TO') || upper.startsWith('RSET') || upper.startsWith('NOOP')) socket.write('250 ok\r\n');
        else if (upper === 'DATA') { data = true; socket.write('354 go\r\n'); }
        else if (upper === 'QUIT') { socket.write('221 bye\r\n'); socket.end(); }
        else socket.write('502 what\r\n');
      }
    });
    socket.on('error', () => {});
  });
  await new Promise<void>((resolve) => imap.listen(0, '127.0.0.1', resolve));
  await new Promise<void>((resolve) => smtp.listen(0, '127.0.0.1', resolve));
  return {
    imapPort: (imap.address() as AddressInfo).port,
    smtpPort: (smtp.address() as AddressInfo).port,
    sent,
    commands,
    newPassword: (to) => { password = to; for (const socket of signedIn) socket.destroy(); },
    close: async () => { await shut(imap); await shut(smtp); },
  };
}

/** A ManageSieve server (RFC 5804) for the away reply: its scripts and which one runs, as the app left them. */
export interface SieveFixture { port: number; scripts: Map<string, string>; active: () => string | null; close: () => Promise<void> }

/** Plain ManageSieve on this computer (the app talks to a test server without TLS), with the extensions given. */
export async function startSieveServer(password: string, extensions = 'fileinto vacation date relational include', scripts = new Map<string, string>(), active: string | null = null): Promise<SieveFixture> {
  let running = active;
  const quoted = (line: string): string[] => [...line.matchAll(/"((?:[^"\\]|\\.)*)"|(\{\d+\+?\})/g)].map((m) => (m[1] ?? m[2] ?? '').replace(/\\(.)/g, '$1'));
  const server = net.createServer((socket) => {
    held(server, socket);
    let buffer = Buffer.alloc(0);
    const say = (s: string) => socket.write(s + '\r\n');
    say(`"IMPLEMENTATION" "Fake"\r\n"SIEVE" "${extensions}"\r\n"SASL" "PLAIN"\r\nOK "Hello"`);
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const end = buffer.indexOf('\r\n');
        if (end < 0) return;
        const line = buffer.subarray(0, end).toString();
        const words = quoted(line);
        const command = line.split(' ')[0]!.toUpperCase();
        if (command === 'PUTSCRIPT') {
          const n = Number(/\{(\d+)\+?\}$/.exec(line)![1]);
          if (buffer.length < end + 2 + n + 2) return;
          scripts.set(words[0]!, buffer.subarray(end + 2, end + 2 + n).toString());
          buffer = buffer.subarray(end + 2 + n + 2);
          say('OK');
          continue;
        }
        buffer = buffer.subarray(end + 2);
        if (command === 'AUTHENTICATE') say(Buffer.from(words[1] ?? '', 'base64').toString().endsWith(`\0${password}`) ? 'OK' : 'NO "Bad password"');
        else if (command === 'LISTSCRIPTS') say([...scripts.keys()].map((n) => `"${n}"${n === running ? ' ACTIVE' : ''}`).concat('OK').join('\r\n'));
        else if (command === 'GETSCRIPT') { const t = scripts.get(words[0]!); say(t === undefined ? 'NO "No such script"' : `{${Buffer.byteLength(t)}}\r\n${t}\r\nOK`); }
        else if (command === 'SETACTIVE') { running = words[0] || null; say('OK'); }
        else if (command === 'LOGOUT') { say('OK'); socket.end(); }
        else say('NO "What?"');
      }
    });
    socket.on('error', () => {});
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { port: (server.address() as AddressInfo).port, scripts, active: () => running, close: () => shut(server) };
}
