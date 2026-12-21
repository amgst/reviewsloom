# TrustLoom

TrustLoom is a Shopify app for product reviews and Q&A. Shoppers leave star
ratings, text and photos on product pages, ask questions, and vote reviews as
helpful. Merchants moderate everything from the Shopify admin.

## Features

- Product review widget, star rating badge, review carousel and Q&A block
  (theme app extension in `extensions/reviewloom-widget`), plus an auto-embed.
- Photo reviews (up to three images, stored in the shop's Shopify Files).
- Moderation: approve, reject, trash with a 30-day recycle bin, and optional
  automatic publishing by star rating.
- Reviewer rewards: an optional one-time 10% or 20% discount code.
- CSV import (including Judge.me, Loox, Yotpo and Shopify Product Reviews
  exports), CSV export and an analytics dashboard.
- No customer email addresses are collected or stored.

## Stack

Remix (Vite) on Vercel, Prisma with Postgres (Supabase), Shopify App Bridge and
Polaris. Storefront requests go through the Shopify app proxy at
`/apps/reviewloom`.

## Development

```shell
npm ci
cp .env.example .env   # fill in your own values
npm run migrate:deploy # against a separate development database
npm run dev            # shopify app dev
```

Run `npm run check` (tests, lint and build) before releasing.

## Deployment

Pushing to `main` deploys production on Vercel. `npm run vercel-build` applies
pending database migrations first; preview and local builds do not. A Vercel
cron calls `/internal/jobs` once a day (needs `CRON_SECRET`) for scheduled
publishing, trash purging and cleanup. Theme extension changes are released
separately with `npm run deploy`.

The product roadmap is in [docs/ROADMAP.md](docs/ROADMAP.md).

Release steps, monitoring, recovery and storefront QA are in
[the operations guide](docs/OPERATIONS.md). The latest security review is in
[docs/SECURITY_AUDIT_2026-10-29.md](docs/SECURITY_AUDIT_2026-10-29.md).
