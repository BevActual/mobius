/**
 * A note locked with a password, as Apple Notes locks one: its title stays in the open (so the list can name it), and
 * everything else is sealed in one comment line under it:
 *
 *     # Diary
 *
 *     <!-- mobius-locked: {"v":1,"iter":600000,"salt":"…","iv":"…","data":"…"} -->
 *
 * The words are AES-GCM encrypted with a key made from the password by PBKDF2 (SHA-256, 600,000 rounds, as OWASP
 * advises in 2025), a fresh salt per note and a fresh IV per save. The password is kept nowhere: a wrong one fails
 * GCM's check. Other apps, the agent and search see only the title and the sealed line. The host keeps no earlier
 * versions of a locked note (`is_locked` in crates/mobius-workspace/src/notes.rs).
 */

const LINE = /^<!--\s*mobius-locked:\s*(\{.*\})\s*-->\s*$/m;
const ROUNDS = 600_000;

export interface Sealed { v: 1; iter: number; salt: string; iv: string; data: string }
/** A note opened with its password: the key to seal it again, made once (making one takes a moment). */
export interface NoteKey { key: CryptoKey; salt: string; iter: number }

export const isLockedNote = (content: string): boolean => LINE.test(content);

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** The sealed part of a locked note, or null when it is not one or is damaged. */
export function sealedOf(content: string): Sealed | null {
  const m = LINE.exec(content);
  if (!m) return null;
  try {
    const raw = JSON.parse(m[1]!) as Partial<Sealed>;
    if (raw.v !== 1 || typeof raw.salt !== 'string' || typeof raw.iv !== 'string' || typeof raw.data !== 'string') return null;
    const iter = typeof raw.iter === 'number' && raw.iter >= 100_000 && raw.iter <= 10_000_000 ? raw.iter : ROUNDS;
    return { v: 1, iter, salt: raw.salt, iv: raw.iv, data: raw.data };
  } catch { return null; }
}

/** The title a locked note shows: its first `# ` heading, which stays in the open. */
export function lockedTitle(content: string): string {
  const m = /^#\s+(.+)$/m.exec(content);
  return m ? m[1]!.trim() : '';
}

export async function makeKey(password: string, salt?: string, iter = ROUNDS): Promise<NoteKey> {
  const saltBytes = salt ? fromB64(salt) : crypto.getRandomValues(new Uint8Array(16));
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { key, salt: toB64(saltBytes), iter };
}

/** The note's words sealed: its title in the open, the whole Markdown (title included) in the sealed line. */
export async function seal(markdown: string, k: NoteKey): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k.key, new TextEncoder().encode(markdown)));
  const sealed: Sealed = { v: 1, iter: k.iter, salt: k.salt, iv: toB64(iv), data: toB64(data) };
  const title = (/^#\s+(.+)$/m.exec(markdown)?.[1] ?? 'Locked note').trim();
  return `# ${title}\n\n<!-- mobius-locked: ${JSON.stringify(sealed)} -->\n`;
}

/** The note's words with this password and its key to seal it again, or null when the password is wrong. */
export async function unseal(content: string, password: string): Promise<{ markdown: string; key: NoteKey } | null> {
  const sealed = sealedOf(content);
  if (!sealed) return null;
  const key = await makeKey(password, sealed.salt, sealed.iter);
  const markdown = await openWith(sealed, key);
  return markdown === null ? null : { markdown, key };
}

/** Opened with a key already made (the same password and salt): no waiting for the key again. */
export async function unsealWith(content: string, key: NoteKey): Promise<string | null> {
  const sealed = sealedOf(content);
  return sealed && sealed.salt === key.salt && sealed.iter === key.iter ? openWith(sealed, key) : null;
}

async function openWith(sealed: Sealed, k: NoteKey): Promise<string | null> {
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(sealed.iv) }, k.key, fromB64(sealed.data));
    return new TextDecoder().decode(plain);
  } catch { return null; }
}

/**
 * The password typed this session, so other locked notes open without asking again, as Apple Notes does until "Lock
 * now". Held in this window's memory only; Lock now forgets it.
 */
let remembered: string | null = null;
export const sessionPassword = () => remembered;
export const rememberPassword = (password: string | null) => { remembered = password; };
