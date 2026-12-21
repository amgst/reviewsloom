import { json } from "@remix-run/node";
import prisma from "../db.server";
import { createReviewDiscountCode } from "../discounts.server";
import { assertReviewProduct } from "../review-product.server";
import {
  reviewFormData,
  validateReviewPhotos,
  uploadReviewPhotos,
  deleteUploadedPhotos,
} from "../review-photos.server";
import {
  storefrontContext,
  limitStorefront,
  visitorKey,
  textField,
  httpsUrl,
  limitShopAction,
  takeDailyAllowance,
} from "../security.server";

// Rewards are handed out instantly and never depend on rating or moderation.
// These caps bound what a script can collect by posting junk reviews.
const REWARDS_PER_VISITOR_PER_DAY = 1;
const REWARDS_PER_STORE_PER_DAY = 20;
// Very short or repeated text is the cheapest thing for a script to post, so it
// can still be saved as a review but never earns a reward.
const REWARD_MIN_BODY_LENGTH = 10;
// Helpful votes drive the default sort. A store-wide daily cap stops a script
// that rotates visitor tokens from pushing one review to the top.
const VOTES_PER_STORE_PER_DAY = 500;

const SORTS = {
  relevance: [{ helpfulCount: "desc" }, { createdAt: "desc" }],
  newest: [{ createdAt: "desc" }],
  highest: [{ rating: "desc" }, { createdAt: "desc" }],
  lowest: [{ rating: "asc" }, { createdAt: "desc" }],
};
const fail = (error) => {
  if (error instanceof Response) return error;
  console.error("[api.reviews] request failed", {
    name: error.name,
    code: error.code,
  });
  return json(
    { error: "Reviews are temporarily unavailable. Please try again." },
    { status: 500 },
  );
};

export const loader = async ({ request }) => {
  try {
    const { shop, settings } = await storefrontContext(request);
    const url = new URL(request.url);
    const productId = url.searchParams.get("product_id");
    if (productId && productId.length > 100)
      return json({ error: "Invalid product." }, { status: 400 });
    const limit = Math.min(
      24,
      Math.max(1, Math.floor(Number(url.searchParams.get("limit")) || 10)),
    );
    const page = Math.min(
      10000,
      Math.max(1, Math.floor(Number(url.searchParams.get("page")) || 1)),
    );
    const star = [1, 2, 3, 4, 5].includes(Number(url.searchParams.get("star")))
      ? Number(url.searchParams.get("star"))
      : null;
    const sort = Object.hasOwn(SORTS, url.searchParams.get("sort"))
      ? url.searchParams.get("sort")
      : "relevance";
    if (!settings.widgetSeenAt)
      await prisma.reviewSettings.updateMany({
        where: { shop, widgetSeenAt: null },
        data: { widgetSeenAt: new Date() },
      });
    const baseWhere = {
      shop,
      ...(productId ? { productId } : {}),
      status: "APPROVED",
      deletedAt: null,
    };
    const where = { ...baseWhere, ...(star ? { rating: star } : {}) };
    const [ratingCounts, filteredCount, reviews] = await Promise.all([
      prisma.review.groupBy({
        by: ["rating"],
        where: baseWhere,
        _count: { rating: true },
      }),
      prisma.review.count({ where }),
      prisma.review.findMany({
        where,
        orderBy: [...SORTS[sort], { id: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          reviewer: true,
          rating: true,
          body: true,
          imageUrl: true,
          productName: true,
          createdAt: true,
          helpfulCount: true,
          notHelpfulCount: true,
          images: { orderBy: { position: "asc" }, select: { url: true } },
        },
      }),
    ]);
    const count = ratingCounts.reduce((sum, row) => sum + row._count.rating, 0);
    const sum = ratingCounts.reduce(
      (total, row) => total + row.rating * row._count.rating,
      0,
    );
    return json(
      {
        average: count ? Number((sum / count).toFixed(1)) : 0,
        count,
        filteredCount,
        page,
        totalPages: Math.max(1, Math.ceil(filteredCount / limit)),
        sort,
        star,
        reviews: reviews.map(({ imageUrl, ...review }) => ({
          ...review,
          images: [imageUrl, ...review.images.map((i) => i.url)].filter(
            (u) => u && httpsUrl(u),
          ),
        })),
        distribution: [5, 4, 3, 2, 1].map((stars) => ({
          stars,
          count:
            ratingCounts.find((r) => r.rating === stars)?._count.rating || 0,
        })),
        settings: {
          accentColor: settings.accentColor,
          starStyle: settings.starStyle,
          alignment: settings.alignment,
          reviewFormOn: settings.reviewFormOn,
        },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return fail(error);
  }
};

// Returns why a saved review can't earn a reward, or null when it can.
async function rewardTextProblem(shop, reviewId, body) {
  const text = body.replace(/\s+/g, " ").trim();
  if (text.length < REWARD_MIN_BODY_LENGTH)
    return `Your review was saved. Reviews need at least ${REWARD_MIN_BODY_LENGTH} characters to earn a reward.`;
  const duplicate = await prisma.review.findFirst({
    where: {
      shop,
      id: { not: reviewId },
      body,
      createdAt: { gte: new Date(Date.now() - 7 * 86400000) },
    },
    select: { id: true },
  });
  return duplicate
    ? "Your review was saved. Reviews that repeat another review's text don't earn a reward."
    : null;
}

export const action = async ({ request }) => {
  try {
    const { shop, settings } = await storefrontContext(request);
    const url = new URL(request.url);
    const data = await reviewFormData(request);
    const productId = url.searchParams.get("product_id");
    if (!productId || !/^\d{1,30}$/.test(productId))
      return json({ error: "A product is required." }, { status: 400 });
    if (data.get("intent") === "vote") {
      await limitStorefront(request, shop, "vote", 60, data);
      await limitShopAction(
        shop,
        "votes",
        VOTES_PER_STORE_PER_DAY,
        "This store has reached today's limit for helpful votes. Please try again tomorrow.",
      );
      const reviewId = textField(data, "review_id", 100, true);
      const vote = data.get("vote");
      if (!["up", "down"].includes(vote))
        return json({ error: "Invalid vote." }, { status: 400 });
      const where = {
        id: reviewId,
        shop,
        productId,
        status: "APPROVED",
        deletedAt: null,
      };
      const review = await prisma.review.findFirst({
        where,
        select: { id: true },
      });
      if (!review) return json({ error: "Review not found." }, { status: 404 });
      try {
        const result = await prisma.$transaction(async (tx) => {
          await tx.reviewVote.create({
            data: { reviewId, voterKey: visitorKey(request, shop, data) },
          });
          return tx.review.update({
            where,
            data:
              vote === "up"
                ? { helpfulCount: { increment: 1 } }
                : { notHelpfulCount: { increment: 1 } },
            select: { helpfulCount: true, notHelpfulCount: true },
          });
        });
        return json(result);
      } catch (error) {
        if (error.code === "P2002")
          return json(
            { error: "You have already voted on this review." },
            { status: 409 },
          );
        throw error;
      }
    }
    await limitStorefront(request, shop, "review", 10, data);
    if (!settings.reviewFormOn)
      return json({ error: "Review collection is paused." }, { status: 403 });
    const rating = Number(data.get("rating"));
    if (!Number.isInteger(rating) || rating < 1 || rating > 5)
      return json({ error: "Choose a rating from 1 to 5." }, { status: 400 });
    const reviewer = textField(data, "reviewer", 100, true);
    const body = textField(data, "body", 5000, true);
    await limitShopAction(shop, "reviews");
    const productName =
      textField(data, "product_name", 300) || "Product review";
    const photos = await validateReviewPhotos(data.getAll("photo"));
    // Reviewer discount codes are switched off in this version. Set
    // REVIEW_REWARDS_ENABLED=true to bring them back (see docs/ROADMAP.md).
    const percent =
      process.env.REVIEW_REWARDS_ENABLED === "true"
        ? Number(settings.reviewDiscountPercent)
        : 0;
    if (photos.length || percent > 0)
      await assertReviewProduct(shop, productId);
    if (photos.length) await limitShopAction(shop, "photo-submissions", 30);
    const uploaded = await uploadReviewPhotos(shop, photos);
    let review;
    try {
      review = await prisma.review.create({
        data: {
          shop,
          productId,
          productName,
          reviewer,
          rating,
          body,
          status: "PENDING",
          source: "storefront",
          images: {
            create: uploaded.map((image, position) => ({
              ...image,
              position,
            })),
          },
        },
      });
    } catch (error) {
      try {
        await deleteUploadedPhotos(
          shop,
          uploaded.map((image) => image.shopifyFileId),
        );
      } catch {
        console.error(
          "[review.photos] review-save cleanup requires attention",
          { shop, ids: uploaded.map((image) => image.shopifyFileId) },
        );
      }
      throw error;
    }
    let discountCode = null;
    let discountWarning = null;
    const rewardText =
      percent > 0 ? await rewardTextProblem(shop, review.id, body) : null;
    const rewardAllowed =
      percent > 0 &&
      !rewardText &&
      (await takeDailyAllowance(
        `reward:${visitorKey(request, shop, data)}`,
        REWARDS_PER_VISITOR_PER_DAY,
      ))
        ? await takeDailyAllowance(
            `shop:${shop}:rewards`,
            REWARDS_PER_STORE_PER_DAY,
          )
        : null;
    if (percent > 0 && !rewardAllowed)
      discountWarning = rewardText
        ? rewardText
        : rewardAllowed === null
          ? "Your review was saved. You've already received a review reward today."
          : "Your review was saved. This store has given out all of today's review rewards.";
    if (rewardAllowed) {
      try {
        discountCode = await createReviewDiscountCode(shop, percent);
      } catch (error) {
        discountWarning =
          "Your review was saved, but we couldn't create your discount code. Please contact the store for your reward; don't submit another review.";
        console.error("[review.discount] creation failed", {
          shop,
          reviewId: review.id,
          code: error.code,
        });
      }
      if (discountCode) {
        try {
          await prisma.review.update({
            where: { id: review.id, shop },
            data: { discountCode },
          });
        } catch (error) {
          // The code is valid in Shopify even if linking it to the review fails.
          console.error("[review.discount] association failed", {
            shop,
            reviewId: review.id,
            code: error.code,
          });
        }
      }
    }
    return json(
      {
        review: { id: review.id, status: review.status },
        discountCode,
        discountWarning,
      },
      { status: 201 },
    );
  } catch (error) {
    return fail(error);
  }
};
