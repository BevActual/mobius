# Mobius Workspace website

The home page and the privacy policy. Google needs both on a domain the publisher owns before Mobius can offer Sign in
with Google (Drive first, Calendar later).

**Live at mobiusworkspace.com** (the public name is Mobius Workspace). Merging a change here does not publish it: someone
runs the workflow by hand. The domain is registered at Cloudflare, with its DNS pointing at GitHub Pages. To publish:

1. Check that `privacy/index.html` still matches the app (its date and publisher are filled in),
   including which Google scopes Mobius asks for and anything new that leaves the computer.
2. In the repository's **Settings › Pages**, set **Source** to **GitHub Actions** and the custom domain to
   `mobiusworkspace.com`, then tick **Enforce HTTPS** once the certificate is ready.
3. Run **Actions › website › Run workflow** (`.github/workflows/pages.yml`). It only ever runs by hand.
4. Give Google the home page and privacy policy addresses on the OAuth consent screen.

DNS at Cloudflare, all set to DNS only (grey cloud) so GitHub can issue the certificate: four `A` records for `@`
(185.199.108.153, 185.199.109.153, 185.199.110.153, 185.199.111.153) and a `CNAME` for `www` to `bevactual.github.io`.
Email Routing forwards `hello@mobiusworkspace.com`, the contact address in the privacy policy.

## The domain

The domain is for Mobius as a whole, not only for sign-in. This site is meant to grow into Mobius's home on the web:
docs, and later paid things such as sound packs and plugins for Music, add-ons for other apps, and a Mobius AI service
(build plan, #483). Those are ideas for later, and none of them is built yet.

## Layout

The addresses of the pages below stay put as the site grows, because Google and the app link to them.

| Path | What |
| --- | --- |
| `/` | Home page (`index.html`) |
| `/privacy/` | Privacy policy (`privacy/index.html`) |
| `/phone/` | Mobius on a phone, built from `apps/phone` when the site is published |
| `/assets/` | Stylesheet, mark and pictures shared by every page |

Later sections get their own folders beside these, such as `/docs/`, `/store/` and `/account/`, without moving anything
above. Links use root paths (`/assets/style.css`), so the site expects to be served at the root of its own domain.

The privacy policy covers only what Mobius does today. Any paid service or account adds a section to it before launch.

Plain HTML, one stylesheet and one script, with no build step. To look at it: `cd site && python3 -m http.server 8000`.

## The pages

- `/` is the overview, `/features/` what Mobius does in every app, `/apps/` the list, and `/apps/<name>/` a page for each app
  (Paint, Whiteboard and 3D under the names people see). An app's page has its picture, three parts of it shown large, a film
  where there is one, what to ask Mobius, what else is there, the files it opens and three apps it works with.
- **Parts of a picture** (`.crop`) are cut from the same `assets/shots/` picture by `--x`, `--y` and `--w`. When an app's
  picture is taken again, look at its page: the parts may have moved.
- **Films** are in `assets/clips/`, silent, with a still to start from. `assets/page.js` plays them only while they can be seen,
  and never by itself for people who ask for less motion.

## The home page

It looks and speaks the way the app does ([guide](../docs/design/guide.md)): big type, few words, real pictures, color only
from the apps, and the mark in ink until Mobius works. Light and dark follow the system.

- **The order:** every app and one agent, one email that becomes three things, the moments, Mobius Live, the 25 apps,
  Keep or Discard to try, what stays yours, the download.
- **Movement** is `assets/site.js`. The apps gather behind the window as you scroll, and the email's cards grow out of the
  words that asked for them. On a phone that part plays by itself. Without the script, or for people who ask for less
  motion, everything is simply there.
- **Mobius Live** plays by itself once it is in view, then waits on its question for a real press. The three pictures of the
  week are `live-1`, `live-2` and `live-3`. The bar over them is drawn in HTML so it can move: its look is the one
  `.live-bar` block in `style.css`, copied from the app's `live.css` and `LiveBar.tsx`. When the app's bar changes, change that block.
- **Pictures** are in `assets/shots/`, each with a `-dark` twin: `npm run site-shots` in `apps/desktop` takes them from the
  app with its sample data. CAD's are taken in the real app, because its solids need the kernel, and Photo's,
  Code's, Rooms', 3D's, Design's, Paint's, Video's, Music's, Sheets', Slides', Notes', Files' and Tasks' show work made in the app that isn't in the repository.
- **Say only what the published version does.** Take the pictures and check the words again with each release that
  changes them. The email, the four moments and the redrawn apps came with PRs 1805 and 1807.
- **The mark** is ink and never moves. While Mobius works, a light in the app icon's colors goes round it (`.lit` in
  `style.css`, the colors of `ui/trefoilFluid.ts`). `assets/icon.webp` is the app icon.
- **Nothing loads from anyone else:** Inter is in `assets/fonts/`, and there is no tracking.
