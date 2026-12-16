# Paying for Mobius: the long-term plan

Status: proposal for Andrew, 16 December 2026; the rule question is decided (below). Nothing here is on sale, signed up for or built yet. Prices and costs
were checked on the web on 15 and 16 December 2026 (sources at the end). It replaces nothing: it fills in
[Paying for Mobius, later](build-plan.md#paying-for-mobius-later) from 16 November.

## The plan in one paragraph

The Mobius app stays MIT, free and complete. We charge for the things that cost us money to run for people: a hosted
Mobius server (sync, sharing, the phone app, the web view), team plans for groups leaving Microsoft 365, support for
companies that run their own server, and AI usage for people who don't bring their own. That is the model Bitwarden,
Obsidian, Standard Notes, Proton and Nextcloud already prove: the code is open and free, and people pay for the
service around it because running it themselves is work. The order is: a waitlist and sponsorship now (free), a free
hosted beta once sharing works, then paid personal sync, then teams, then business and AI usage, then a marketplace.

## The rule this plan keeps

Today's rule, from 16 November (#483): **"Mobius stays MIT open source. Anyone can use, change and share every app and
the agent, with no account. Nothing that works today moves behind a payment."**

**Decided by Andrew on 16 December 2026: keep the rule.** This plan keeps it, on one reading: **every feature is in the free app and in the free, self-hosted Mobius server, and
we only charge for running it, storing data, support and AI usage.** That includes the team and business features
(single sign-on, admin, audit logs). A company can run all of it on its own server for nothing. Most won't want to, and
that is what they pay for.

### What would change the rule (Andrew to decide)

| Idea | Changes the rule? | Recommendation |
| --- | --- | --- |
| Charge for hosting, storage, support, AI usage | No | Do it. This is the plan. |
| Sell other people's packs, plugins and add-ons (Music sounds, templates) | No, #483 already allows it | Later, once there are buyers. |
| **"Open core": lock single sign-on, admin or audit logs in the self-hosted server behind a paid licence key** (what Bitwarden and Nextcloud Enterprise do) | **Yes** | **Don't.** It earns more from big companies, but it splits the code, invites forks, and breaks the promise the site makes. Revisit only if business sales stall. |
| Features that exist only in the hosted service, with no open code | **Yes** | Don't. Release the code for everything the hosted service runs. |
| Mobius's own paid content (our own sound packs or template packs) | Mildly: new content, not a feature that works today | Fine if Andrew is happy with it; keep a good free set. |
| **A hosted "cloud runner"** that runs agent jobs on our machines while your laptop is shut | Not the payment rule, but it **breaks "the server stays blind"** from [the job runner plan](../design/mobius-job-runner.md): the runner needs your vault key | Offer only as a clearly labelled opt-in, one sealed machine per person, after the self-hosted runner works. |

## What we'd sell

### 1. Mobius Cloud (personal): the main product

Our hosted copy of the same Mobius server anyone can run.

- **What you get:** sync between all your computers and your phone, the web view and share links, 100 GB of
  end-to-end encrypted storage, a year of version history, backups in a second place, and nothing to install or keep
  up.
- **Price:** **$5 a month, or $48 a year.** In line with Obsidian Sync ($4–5), cheaper than Standard Notes ($90–120 a
  year) and Proton Unlimited ($9.99–12.99), and it covers every app, not one.
- **Family, later:** up to 6 people, 1 TB shared, $8 a month or $80 a year.
- **Free tier:** none at first. Self-hosting is the free tier, and the app works fully with no server. A small free
  hosted tier (say 2 GB, two devices) can come once costs are measured; it helps growth but needs abuse controls.
- **Why people would pay:** they want their notes and documents on their phone and second computer without running a
  server, and our server can't read their files (the encryption is already built), which is a selling point Microsoft
  and Google can't match.

### 2. Mobius Teams: competing with Microsoft 365

For a group of people working together, on our servers.

- **What you get:** everything in Cloud for each person, plus team spaces, shared folders with history and comments,
  co-editing in Docs, Sheets and Slides, team chat and calls, shared calendars, groups, an admin page, and pooled
  storage (1 TB plus 100 GB a seat).
- **Price:** **$6 a seat a month on a yearly plan, $7 month to month.** Microsoft 365 Business Basic goes to $7 and
  Business Standard to $14 in July 2026. We don't host mail (that's decided), so teams keep their mail where it is, and
  the price sits under Basic while giving them desktop apps and an agent that Standard charges double for.
- **Comparable:** Bitwarden Teams $4, AFFiNE Team $10, Proton Workspace $12.99, Zed Business $30.

### 3. Mobius Business

Teams plus what an IT department asks for before it signs.

- **What you get:** single sign-on with the identity system they already have (Microsoft Entra, Google Workspace,
  Okta, Keycloak), automatic user set-up (SCIM), a year of audit log, admin recovery (off by default), a choice of EU or
  US data region, a 99.9% uptime promise, help within one business day, and a data processing agreement.
- **Price:** **$12 a seat a month on a yearly plan.** Microsoft 365 Business Premium is $22.
- The code for all of it is in the free server too. Business customers pay for us running it and answering the phone.

### 4. Support for companies that run their own server

- **What you get:** security notices before they're public, long-term-support releases, help upgrading, email support,
  and a named contact.
- **Price:** **$3 a seat a month, billed yearly, from 25 seats ($900 a year).** Nextcloud charges €71 a user a year
  from 100 users for the same kind of thing, so there is room to rise later.
- This is how Nextcloud earns most of its money (bookings up 50% in 2025, mostly governments and universities).

### 5. Mobius AI: usage for people who don't bring their own

Today people bring a ChatGPT, Claude or Copilot plan, an API key, or a local model. That stays the default and
stays free. Some people want one bill.

- **What it is:** prepaid credit (from $10) for models we reach on their behalf with our own API accounts, charged at
  **the provider's list price plus 10%**, the same as Zed. A spending cap, and usage shown per day in Settings.
- **Not this:** we never proxy anyone's own Claude or ChatGPT sign-in, and never resell a subscription. We use our own
  API accounts under the providers' commercial terms.
- **Why later:** it needs usage metering, fraud controls and a careful read of each provider's terms first.

### 6. Supporters: starts now, costs nothing

- **GitHub Sponsors** on Andrew's personal account: GitHub takes **no fee** there. Tiers such as $5 and $15 a month, plus
  one-off amounts.
- A **Supporter** badge in Mobius and on the site, like Obsidian's Catalyst ($25 once), and early access to the hosted
  beta.
- It won't pay a salary. It does show who cares enough to pay, and they are the first people to invite to the beta.
- No lifetime deals for the hosted service: our costs recur, so a one-off price can't cover them.

### 7. A marketplace, much later

Andrew's idea from 16 November: sound packs and plugins for Music, templates, Abilities and add-ons, sold on the site
and in Store, free and paid ones installed the same way. Makers keep 85%, Mobius keeps 15%. It only earns once
there are many people using Mobius, so it comes last.

### 7b. Per-app offers (Andrew asked 16 December 2026)

Content and services built around single apps. None of them locks a feature: the tools stay free, and these are
either things we make (content), things that cost us to run (hosting, GPUs), or other makers' work sold through the
marketplace.

| App | Content packs | Hosted services | Notes |
| --- | --- | --- | --- |
| Music | Sample packs, drum kits, instrument and synth presets, Workbench devices, song templates | Stem separation, singing voices and sample generation on our GPUs for people without one | The strongest fit. Every sample must be ours or licensed for resale, royalty-free for buyers. Keep a good free starter kit in the app. |
| Publish, Knowledge | Site and wiki themes | Hosting a published site or public wiki on a custom domain | Like Obsidian Publish ($8 a site a month). Costs little to run; likely the best early earner after Cloud. |
| Photo, Canvas | Looks and colour presets (LUTs), brush packs, textures | Upscaling and generative fill on our GPUs | |
| Docs, Slides, Sheets, Design | Template packs, themes, icon sets | | Templates sell steadily but cheaply; good marketplace material. |
| Type | Font families we make | | Mobius has a font editor, so we can make and sell our own fonts. |
| Scene, CAD | Materials, models, part libraries | Cloud rendering | Rendering costs GPU time, so it's fair to charge for it. |
| Video, Voice | Music beds, sound effects, title templates | Transcription, captions and voices on our machines | Local versions stay free. |
| Forms, Calendar bookings | Form and booking page themes | Hosted public forms and booking pages with no server of your own | Folds into Cloud and Teams rather than a separate price. |

Order: hosted publishing and GPU services first (they cost us, so charging is clearly fair, and they need no catalogue),
then Music packs (made or commissioned), then the open marketplace so other makers fill the rest.

### 8. Grants, alongside everything

Open-source grants pay for specific open pieces without giving away any of the company:

- **NLnet** (EU-funded): €5,000 to €50,000 a project. The NGI Zero Commons Fund's last call closed on 1 June 2026;
  NLnet lists other programmes with a next deadline of 3 January 2027. The end-to-end encrypted sync engine and the
  self-hosted server are a good fit. Eligibility for a US-based applicant needs checking.
- **Sovereign Tech Agency** (Germany) funds open infrastructure; the sync protocol could qualify later.

## What we would not do

- Ads, selling data, or anything that reads people's files. The server can't read them anyway.
- Moving any feature of the app behind a payment.
- Lifetime deals for hosted plans.
- Taking investor money before a paid beta shows people will pay. It stays an option later (Zed and AFFiNE raised;
  Obsidian never did and runs on about ten people).

## What it costs to run

Estimates, to be replaced by real numbers from the beta.

### Per person or seat, each month

| Cost | Personal | Team seat | Notes |
| --- | --- | --- | --- |
| Encrypted storage | $0.10–0.35 | $0.30–1.00 | Assumes 15 GB used per person, 50 GB per seat. Hetzner object storage is about €6.50 a TB; Cloudflare R2 goes from $0.015 to $0.0185 a GB in 2027 with free egress. |
| Second copy for backups | $0.05–0.10 | $0.15–0.30 | Hetzner Storage Box is about €2 a TB. |
| Servers (sync, team chat, calls) | $0.10–0.30 | $0.30–1.00 | The sync server only stores sealed data, so it is light. Calls (relay and video bandwidth) are the heavy part. Needs a load test. |
| Payment provider | $0.24 on $48 a year | about $0.30 on $72 a year | A merchant of record (Paddle, Polar, Lemon Squeezy) charges about 5% + $0.50 and handles sales tax and VAT worldwide. Monthly billing costs far more: $0.75 on a $5 charge, so lead with yearly plans. |
| **Total** | **about $0.50–1.00** | **about $1.00–2.50** | Against $4 ($48 a year) and $6 a seat. |

### Fixed, each month, once hosted plans exist

| Cost | Estimate |
| --- | --- |
| Servers in two places (main plus standby), monitoring, status page | $60–150 |
| Email for account sign-up and receipts (a transactional mail service) | $0–20 |
| Code signing (Azure Artifact Signing, already running) | about $10 |
| Apple developer account, once the Mac app ships | about $8 ($99 a year) |
| Company, accounting, insurance | $50–200, depends on where and how the company is formed |
| Domain (mobiusworkspace.com) | about $1 |
| **Total** | **about $150–400** |

Hetzner raised prices sharply twice in 2026 because memory and drives got more expensive, so these move. **Break-even on
fixed costs is roughly 50 to 100 people on yearly personal plans.**

## What it could earn

Illustrations to size the opportunity, not forecasts.

| Stage | People | Yearly revenue |
| --- | --- | --- |
| First paid year | 300 personal, 20 teams of 8 | about $26,000 |
| Replaces one salary | 1,000 personal, 700 team seats | about $100,000 |
| Small company | 3,000 personal, 2,000 seats, 5 support contracts | about $310,000 |
| Obsidian-sized | 20,000 personal, 20,000 seats | about $2.4 million |

As a rule of thumb, 2–5% of people who use a free app pay for its service, so 1,000 paying people needs something like
20,000 to 50,000 people using Mobius.

## The order to launch

Each step waits for the product, not the calendar.

| Step | What | Waits for | Costs money? |
| --- | --- | --- | --- |
| **0. Now** | A Pricing page that says "planned" and a waitlist on the site ([this PR](#the-website)). GitHub Sponsors on Andrew's account. | Andrew's yes to Sponsors (it's his account); the waitlist needs a free Cloudflare Worker deployed, or stays an email link | No |
| **1. Paperwork** | Form the company (Bevington Systems), a business bank account, a payment provider account, terms of service, a refund policy, an updated privacy policy. A trademark attorney check on "Mobius" (Rocket Software holds MOBIUS marks for software). | Andrew | Yes, small (company fees, attorney) |
| **2. Free hosted beta** | 30–50 people from the waitlist (supporters first) on our hosted server, to measure real storage, bandwidth and support load. | Server stage 3 (sharing and co-editing) and accounts steps A1–A3 merged and tried on Andrew's PC | Yes, about $50–100 a month |
| **3. Mobius Cloud** | Paid personal plans, yearly first, with a 30-day trial. Supporters get their first year at half price. | The beta running a month without data loss; the phone app or web view working | Fees only, paid from revenue |
| **4. Mobius Teams** | Team plans. Offer the first ten teams a hand moving off Microsoft 365. | Co-editing, team chat and calls, shared calendars solid (items 2 and 3 of Andrew's 11 December order) | Calls bandwidth |
| **5. Mobius AI** | Prepaid usage at list price plus 10%. | Usage metering; provider terms read | Prepaid by buyers |
| **6. Business and self-host support** | Single sign-on, SCIM, audit, regions, the uptime promise, support contracts. | Someone able to answer support quickly; the first business asking | Time more than money |
| **7. Marketplace** | Paid packs and plugins in Store and on the site. | Thousands of people using Mobius | No |

## Risks

- **Running a hosted service is a promise.** Downtime or a lost file costs trust that took months to earn. Start
  small, keep backups in a second place, and publish a status page.
- **We can't recover a lost password and recovery key**, by design. Support needs to say so plainly at sign-up, and
  teams should turn on admin recovery.
- **The name.** Rocket Software's MOBIUS software marks are live. Get an attorney's view before money is spent on the
  brand or the first paid plan.
- **AI prices and terms change.** Keep "bring your own" as the default, so Mobius AI is a convenience, not a
  dependency.
- **One person.** Business plans need someone on call. That is why they come late, and why the first hire would be
  support and operations, not features.

## Decisions for Andrew

1. ~~**The rule**~~ **Decided 16 December 2026:** keep "nothing behind payment": all features free, including
   self-hosted; charge only for running it, storage, support and AI usage. No open core.
2. **Prices:** $5 / $48 personal, $6 a seat Teams, $12 a seat Business, $3 a seat self-host support, AI at list plus
   10%. Fine to start with, or change any.
3. **GitHub Sponsors on his account:** yes or no. Free; he enrols himself.
4. **When to start the paperwork:** company, payment provider, trademark check.
5. **A free hosted tier:** none at first (recommended) or a small one.
6. **Where the hosted service lives:** EU (Hetzner, cheapest, good for privacy) or US, or both later.

## The website

The draft site (PR #870) gets a [Pricing page](../../site/pricing/index.html) built from this plan. Every paid plan is
marked **planned**, with a waitlist that records which plan someone wants (so we see demand before building it). Until
a small free Cloudflare Worker is deployed for the waitlist (code in `workers/waitlist/`, nothing deployed), the form opens
an email to hello@mobiusworkspace.com instead. The privacy policy gains a short waitlist section.

## Sources

- Bitwarden prices: <https://bitwarden.com/pricing/>
- Obsidian prices: <https://obsidian.md/pricing>; company: <https://rywalker.com/research/obsidian>
- Nextcloud Enterprise prices: <https://nextcloud.com/pricing/>; 2025 growth:
  <https://help.nextcloud.com/t/how-digital-sovereignty-is-accelerating-millions-of-new-enterprise-users-and-over-50-growth-for-nextcloud/242286>
- Zed prices and token billing: <https://zed.dev/pricing>
- Microsoft 365 prices from July 2026: <https://office-watch.com/2026/microsoft-365-business-price-increase-2026/>
- AFFiNE prices: <https://affine.pro/pricing>
- Standard Notes prices: <https://standardnotes.com/plans>
- Proton prices: <https://ifeeltech.com/blog/proton-unlimited-vs-business>
- Hetzner 2026 prices: <https://agentdeals.dev/hetzner-pricing-2026>
- Cloudflare R2 price rise: <https://www.networkworld.com/article/4259084/cloudflare-raises-r2-storage-rates-by-23-putting-cloud-budgets-under-pressure.html>
- Payment provider fees: <https://alexcloudstar.com/md/blog/merchant-of-record-indie-saas-2026/>
- GitHub Sponsors fees: <https://docs.github.com/en/sponsors/sponsoring-open-source-contributors/about-sponsorships-fees-and-taxes>
- NLnet: <https://nlnet.nl/commonsfund/>
