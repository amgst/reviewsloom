# GrowthLoom roadmap

Saved Dec 21, 2026. Plan agreed with Azam: launch a free version on the Shopify
App Store first. Once it is approved, add new features and paid plans. Keep a
free plan for good, because stores already using the app can't be moved to a
paid plan without their approval. Put only new features behind paid plans.

## Phase 1: free version for App Store review (now)
- Support email on the privacy page (waiting on Azam).
- App listing: screenshots, short description, demo store link.
- Test install, setup and uninstall on a fresh development store.

## Phase 2: hardening before or soon after launch
- Bot check on the review form (Cloudflare Turnstile): needs Cloudflare keys and a theme extension release.
- Give discount codes only after a review is approved (needs a way to deliver the code later).
- Let merchants set their own daily caps for reviews, questions and rewards.
- Upgrade Remix to React Router 7 and work through the 12 Dependabot updates.
- Move build tools (vite, @remix-run/dev) to devDependencies to clear most npm audit warnings.
- Scan the full git history for leaked secrets (the repo is public).

## Next version: reviewer discount codes (built, switched off)
- Removed from v1 on Dec 21, 2026 to keep the first release simple.
- The code is still in the app: app/discounts.server.js and the reward flow in app/routes/api.reviews.jsx.
- To bring it back: set REVIEW_REWARDS_ENABLED=true, add write_discounts back to the scopes, restore the
  "Discount for reviewers" card in Settings (see git history), and add it back to the privacy page.
- Plan to add: a list of issued codes in the app, and giving the code only after the review is approved.

## Phase 3: new features (paid plans)
Win more trust
- Public replies from the store owner under a review.
- Verified buyer badge when the product appears in a real order.
- Video reviews stored in Shopify Files.

Bring in traffic and sales
- Star ratings in Google search (product rich snippets / JSON-LD).
- Google Shopping product reviews feed.
- Reviews on more pages: homepage review wall, stars on collection pages and in the cart.

Collect more reviews
- WhatsApp review requests after delivery (strong for cash-on-delivery stores in Pakistan and India).
- Review prompt on Shopify's order status page, no email needed.
- One-click import from Judge.me, Loox and Yotpo.

Save the store owner time
- AI review summary ("customers say") per product.
- AI spam filter before moderation.
- Slack or email alert for 1 and 2 star reviews.

## Paid plans (Shopify Billing API)
- Free: today's features.
- Paid tiers: video reviews, AI features, Google feed, WhatsApp requests, branding removal, higher limits.
