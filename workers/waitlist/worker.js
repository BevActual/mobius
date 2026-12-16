// The website's waitlist: a Cloudflare Worker that keeps an email and the plan someone wants, in a D1 database.
// Free on Cloudflare's free plan at this size. Nothing is deployed until Andrew runs `npx wrangler deploy` (README.md).
//
// POST /waitlist  {"email": "...", "plan": "cloud|teams|business|support|ai|publish|gpu|packs", "people": 1}  ->  204
// Anything else -> 404. Only the website's own origin may post.

const PLANS = new Set(['cloud', 'teams', 'business', 'support', 'ai', 'publish', 'gpu', 'packs']);
const ORIGINS = new Set(['https://mobiusworkspace.com', 'https://www.mobiusworkspace.com']);
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

function cors(origin) {
  return ORIGINS.has(origin)
    ? { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', vary: 'origin' }
    : {};
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('origin') || '';
    if (url.pathname !== '/waitlist') return new Response('Not found', { status: 404 });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    if (request.method !== 'POST' || !ORIGINS.has(origin)) return new Response('Not allowed', { status: 403 });

    let body;
    try {
      body = await request.json();
    } catch {
      return new Response('Bad request', { status: 400, headers: cors(origin) });
    }
    const email = String(body.email || '').trim().toLowerCase();
    const plan = String(body.plan || '');
    const people = Math.min(Math.max(Math.trunc(Number(body.people) || 1), 1), 100000);
    if (email.length > 320 || !EMAIL.test(email) || !PLANS.has(plan)) {
      return new Response('Bad request', { status: 400, headers: cors(origin) });
    }

    // One row per email and plan; joining again only updates the head count.
    await env.DB.prepare(
      `INSERT INTO waitlist (email, plan, people, joined) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (email, plan) DO UPDATE SET people = excluded.people`,
    ).bind(email, plan, people, new Date().toISOString()).run();

    return new Response(null, { status: 204, headers: cors(origin) });
  },
};
