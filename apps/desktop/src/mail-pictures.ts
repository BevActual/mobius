/**
 * Pictures from the web in an email's HTML. They are held back until the person asks (a picture loads from the
 * sender's server, which learns the mail was opened), as Superhuman and Apple Mail's Protect Mail Activity do. When
 * shown, the tracking pixels a sender hides in the mail (a 1×1 or hidden picture) are still left out.
 *
 * The frame's Content-Security-Policy is not enough on its own: Chromium's preload scanner fetches a srcdoc's
 * pictures before the policy in its <meta> applies. So the HTML itself is changed before it is shown.
 */

const WEB = String.raw`(?:https?:)?\/\/`;
/** A start tag, its attributes read past any > inside quotes. */
const TAG = /<([a-z][a-z0-9:-]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
const IMG = /<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;

/** Whether the HTML has pictures from the web: an <img> or a background from http(s). */
export function hasWebPictures(html: string): boolean {
  return new RegExp(String.raw`<img\b[^>]*\bsrc(?:set)?\s*=\s*["']?\s*${WEB}`, 'i').test(html) || new RegExp(String.raw`\bbackground\s*=\s*["']?\s*${WEB}`, 'i').test(html) || new RegExp(String.raw`url\(\s*["']?\s*${WEB}`, 'i').test(html);
}

/**
 * The HTML as shown: never anything that runs or loads a page or a style from the web (scripts, frames, objects,
 * linked style sheets, a <base>), and pictures from the web only with `pictures` (less their tracking pixels).
 * What is held back keeps its address under data-held-*, so nothing is fetched.
 */
export function shownHtml(html: string, pictures: boolean): string {
  let out = html
    .replace(/<(script|iframe|frame|object|embed|applet|audio|video)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<\/?(script|iframe|frame|frameset|object|embed|applet|link|base|meta|audio|video|track)\b[^>]*>/gi, '')
    .replace(new RegExp(String.raw`@import\s+(?:url\()?\s*["']?\s*${WEB}[^;]*;?`, 'gi'), '');
  // Inside the remaining tags: only pictures may come from the web, and only when asked for.
  out = out.replace(TAG, (tag, name: string, attrs: string) => {
    const picture = /^(img|td|th|table|body|div|tr|source|input|picture|v:fill|v:image)$/i.test(name);
    const held = attrs
      .replace(new RegExp(String.raw`\b(src|srcset|background|poster|data|href|action|formaction|xlink:href|lowsrc|dynsrc)(\s*=\s*["']?\s*)(${WEB})`, 'gi'), (all, attr: string, eq: string, web: string) => {
        const a = attr.toLowerCase();
        if (a === 'href' && /^(a|area)$/i.test(name)) return all;
        if (pictures && picture && (a === 'src' || a === 'srcset' || a === 'background')) return all;
        return `data-held-${a.replace(':', '-')}${eq}${web}`;
      });
    return held === attrs ? tag : `<${name}${held}>`;
  });
  if (!pictures) out = out.replace(new RegExp(String.raw`url\(\s*["']?\s*${WEB}[^)]*\)`, 'gi'), 'none');
  return pictures ? withoutPixels(out) : out;
}

/**
 * Whether an email brings colors or pictures of its own. One that does is drawn on white, as its sender designed it;
 * plain words (most mail between people) take the app's own page and ink, so they read right in a dark theme.
 */
export const hasOwnLook = (html: string): boolean => /<(?:img|style|picture|svg|v:\w+)\b|\bbgcolor\s*=|<font\b[^>]*\bcolor\s*=|<[^>]*\bstyle\s*=\s*(?:"[^"]*|'[^']*)(?:\bcolor|\bbackground)[^:;"']*:/i.test(html);

const SIZE = (tag: string, side: 'width' | 'height') => {
  const attr = new RegExp(`\\b${side}\\s*=\\s*["']?\\s*(\\d+(?:\\.\\d+)?)`, 'i').exec(tag);
  const style = new RegExp(`[;"'\\s]${side}\\s*:\\s*(\\d+(?:\\.\\d+)?)px`, 'i').exec(tag);
  const v = attr?.[1] ?? style?.[1];
  return v === undefined ? null : Number(v);
};

/** Whether an <img> tag is a tracking pixel: 2 px or less on a side, or hidden. */
export function isPixel(tag: string): boolean {
  const w = SIZE(tag, 'width');
  const h = SIZE(tag, 'height');
  if ((w !== null && w <= 2) || (h !== null && h <= 2)) return true;
  return /display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?![.\d]*[1-9])/i.test(tag);
}

/** The HTML without its tracking pixels, to show with pictures from the web. */
export function withoutPixels(html: string): string {
  return html.replace(IMG, (tag) => (isPixel(tag) && new RegExp(String.raw`\bsrc\s*=\s*["']?\s*${WEB}`, 'i').test(tag) ? '' : tag));
}

/** The place an address is at, as kept for "always for everyone there": `@domain`. */
export const placeOf = (email: string) => {
  const at = email.lastIndexOf('@');
  return at < 0 ? '' : email.slice(at).toLowerCase();
};

/** Whether a sender's pictures are always shown: their address, or their place (`@domain`), is on the list. */
export function picturesFrom(list: readonly string[] | undefined, email: string): boolean {
  if (!list || !email) return false;
  const e = email.toLowerCase();
  return list.includes(e) || list.includes(placeOf(e));
}
