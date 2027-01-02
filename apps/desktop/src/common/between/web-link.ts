/**
 * A web link clicked in an app (a note, say): the shell shows it in the Browser, in the tab it is already open in or a
 * new one, so clicking it twice never opens it twice. With Ctrl (Cmd on a Mac) it opens there without leaving the app.
 */
export const WEB_LINK_EVENT = 'mobius:web-link';

export interface WebLink {
  url: string;
  /** Have it ready in the Browser without switching to it. */
  background: boolean;
}

export function openWebLink(url: string, background = false) {
  window.dispatchEvent(new CustomEvent<WebLink>(WEB_LINK_EVENT, { detail: { url, background } }));
}

/** The same page, give or take a trailing slash or a #part: a page opens once. */
export function sameUrl(a: string, b: string): boolean {
  const plain = (u: string) => u.replace(/#.*$/, '').replace(/\/+$/, '');
  return plain(a) === plain(b);
}

/**
 * Where a tab that has the page open goes for a link to a place on it (`#prices`, or `#:~:text=` and the words): the tab's
 * own address with that place, so the page moves there and is not loaded again. Null when the link names no place.
 */
export function placeIn(tab: string, link: string): string | null {
  const place = /#.+$/.exec(link)?.[0];
  return place ? tab.replace(/#.*$/, '') + place : null;
}

/** Shows a page in the Browser: in the tab of `tabs` it is already open in, at the place the link names, or in a new one. */
export function toPage(url: string, tabs: readonly { id: string; url: string }[]): void {
  const browser = window.mobius.browser, tab = tabs.find((t) => sameUrl(t.url, url));
  if (!tab) { void browser.open(url); return; }
  browser.activate(tab.id);
  const place = placeIn(tab.url, url);
  if (place) void browser.navigate(tab.id, place);
}

/** The same from any window, and from what does not know the open tabs: an answer's sources, a report's. */
export async function openPage(url: string): Promise<void> {
  toPage(url, await window.mobius.browser.getState().then((s) => s.tabs).catch(() => []));
}
