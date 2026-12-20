import { json } from "@remix-run/node";
import { safeEqual } from "../security.server";
import prisma from "../db.server";
import {
  autoPublishEligibleReviews,
  purgeExpiredTrash,
  shopsWithExpiredTrash,
} from "../reviews.server";

async function run(request) {
  if (
    !process.env.CRON_SECRET ||
    !safeEqual(
      request.headers.get("authorization") || "",
      `Bearer ${process.env.CRON_SECRET}`,
    )
  )
    return json({ error: "Unauthorized" }, { status: 401 });
  const publishing = await prisma.reviewSettings.findMany({
    where: { autoPublishThreshold: { not: "disabled" } },
    select: { shop: true, autoPublishThreshold: true },
  });
  for (const settings of publishing)
    await autoPublishEligibleReviews(
      settings.shop,
      settings.autoPublishThreshold,
    );
  // Per shop, so each shop's review photos are removed from its Shopify Files.
  for (const shop of await shopsWithExpiredTrash())
    await purgeExpiredTrash(shop);
  await prisma.storefrontRateLimit.deleteMany({
    where: { expiresAt: { lt: new Date() } },
  });
  await prisma.reviewVote.deleteMany({
    where: { createdAt: { lt: new Date(Date.now() - 365 * 86400000) } },
  });
  return json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
export const loader = ({ request }) => run(request);
export const action = ({ request }) => run(request);
