# Parent-report worker (Cloudflare, free tier)

Stores the student's progress snapshot (numbers only, no code or chat) so a parent can open a private link.

```
npm i -g wrangler && wrangler login
wrangler kv namespace create REPORTS      # paste the printed id into wrangler.toml
wrangler deploy                           # prints https://<name>.<you>.workers.dev
```
Then set `REPORT_API` in `web/js/config.js` to that URL (no trailing slash) and redeploy the site.

Optional weekly email digest: `wrangler secret put RESEND_API_KEY` and set `MAIL_FROM` (free Resend account).

Tests: `node --test worker/test/worker.test.mjs`
