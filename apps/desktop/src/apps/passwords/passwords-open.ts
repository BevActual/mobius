/**
 * Open and sign in (docs/apps/browse-and-find.md#passwords): an entry's own page in a new tab, with its user name and
 * password put in once the sign-in form is there. The host does the filling and decides whether it may (the entry's own
 * site, over https, never on a tab Mobius is using), exactly as the Browser's key button does; this only asks it again
 * while the page loads. Nothing is submitted: the person presses Sign in on the page.
 */

/** How long the page gets to show a sign-in form, and how often it is asked, in ms. After that the Browser's key button does it. */
const WAIT = 20_000;
const AGAIN = 500;

/** The page an entry's website opens at, or null when what is written there is no web address. */
export function pageOf(url: string): string | null {
  const t = url.trim();
  if (/^https?:\/\/[^\s/]/i.test(t)) return t;
  // Written without its beginning: a secure page, as nothing else is filled.
  return /^[a-z\d-]+(\.[a-z\d-]+)*\.[a-z][a-z\d-]*(:\d+)?([/?#]\S*)?$/i.test(t) ? `https://${t}` : null;
}

/** Whether the page could be opened. The form is filled after that, by itself. */
export async function openAndSignIn(id: string, page: string, pause = (ms: number) => new Promise<void>((done) => { window.setTimeout(done, ms); })): Promise<boolean> {
  const { browser, passwords } = window.mobius;
  const tab = await browser.open(page).catch(() => null);
  if (!tab) return false;
  void (async () => {
    for (let waited = 0; waited < WAIT; waited += AGAIN) {
      await pause(AGAIN);
      const { tabs } = await browser.getState();
      // Closed meanwhile: nobody is waiting for it.
      if (!tabs.some((t) => t.id === tab)) return;
      const got = await passwords?.fill(tab, id);
      if (!got || got.ok || got.locked) return;
    }
  })().catch(() => undefined);
  return true;
}
