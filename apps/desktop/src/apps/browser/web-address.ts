/**
 * A web address typed where Mobius is asked (Home's message box, a new tab): the page to open, or null when the text
 * is a question or a request for Mobius. Only a single word that is plainly an address counts, as in a browser's
 * address bar: `https://…`, a host name with a dot and a known shape (`example.com/path`), `localhost:5173`, or an IP
 * address with an optional port. Anything with a space, a question mark at the end, or no dot is for Mobius.
 */
export function addressOf(text: string): string | null {
  const t = text.trim();
  if (!t || /\s/.test(t) || t.length > 2048) return null;
  if (/^https?:\/\/\S+$/i.test(t)) {
    try { return new URL(t).href; } catch { return null; }
  }
  // A scheme of another kind (mailto:, javascript:, file:) is not opened from here.
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(t) && !/^localhost:/i.test(t)) return null;
  const host = t.split(/[/?#]/, 1)[0]!;
  const name = host.replace(/:\d{1,5}$/, '');
  const ip = /^(\d{1,3})(\.\d{1,3}){3}$/.test(name) && name.split('.').every((n) => Number(n) <= 255);
  const local = /^localhost$/i.test(name);
  // Labels of letters, digits and hyphens, ending in a top-level name of letters (two or more): "plan.md" is a file
  // name, not a site, so a few common file endings are left for Mobius.
  const site = /^(?!-)[a-z0-9-]{1,63}(\.(?!-)[a-z0-9-]{1,63})*\.[a-z]{2,24}$/i.test(name) && !/\.(md|txt|pdf|docx?|xlsx?|pptx?|csv|json|png|jpe?g|gif|zip)$/i.test(name);
  if (!ip && !local && !site) return null;
  try { return new URL(`${local || ip ? 'http' : 'https'}://${t}`).href; } catch { return null; }
}
