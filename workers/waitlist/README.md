# Waitlist worker

Keeps the email and plan of people who join the waitlist on the website's [Pricing page](../../site/pricing/index.html),
so we can see which plans people want before they exist. It is a Cloudflare Worker with a D1 database, both free at
this size on Cloudflare's free plan. **Nothing is deployed.** Until it is, the form opens an email to
hello@mobiusworkspace.com with the same details.

## Turn it on (Andrew)

The domain is on Cloudflare already, so this is four commands from this folder (it asks you to sign in to Cloudflare
the first time):

```
npx wrangler d1 create mobius-waitlist
npx wrangler d1 execute mobius-waitlist --remote --file schema.sql
npx wrangler deploy
```

Put the `database_id` the first command prints into `wrangler.toml` before `deploy`. `deploy` prints the worker's
address, like `https://mobius-waitlist.<your-subdomain>.workers.dev`. Then point the Pricing page's form at it: in
`site/pricing/index.html`, change `data-endpoint=""` to `data-endpoint="https://mobius-waitlist.<your-subdomain>.workers.dev/waitlist"`,
merge, and run **Actions › website**. The site's DNS doesn't change.

## Read and delete

```
npx wrangler d1 execute mobius-waitlist --remote --command "SELECT plan, COUNT(*), SUM(people) FROM waitlist GROUP BY plan"
npx wrangler d1 execute mobius-waitlist --remote --command "DELETE FROM waitlist WHERE email = 'someone@example.com'"
```

The privacy policy's waitlist section promises the list is used only to say when a plan opens, and that anyone can ask
to be removed. Keep it that way.
