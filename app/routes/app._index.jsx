import { json } from "@remix-run/node";
import { Link, useLoaderData } from "@remix-run/react";
import {
  Badge,
  BlockStack,
  Button,
  Card,
  Divider,
  InlineGrid,
  InlineStack,
  Page,
  Text,
} from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { boundedFormData } from "../security.server";
import { autoPublishEligibleReviews } from "../reviews.server";
import { OnboardingWizard } from "../components/OnboardingWizard";
import {
  formatDate,
  Initial,
  Metric,
  Stars,
  statusInfo,
} from "../components/ReviewBits";

const LATEST_COUNT = 5;

export const loader = async ({ request }) => {
  const {
    session: { shop },
  } = await authenticate.admin(request);
  const settings = await prisma.reviewSettings.upsert({
    where: { shop },
    create: { shop },
    update: {},
  });
  await autoPublishEligibleReviews(shop, settings.autoPublishThreshold);
  const active = { shop, deletedAt: null };
  const [groups, average, ratings, recent, withPhotos, latest, openQuestions] =
    await Promise.all([
      prisma.review.groupBy({ by: ["status"], where: active, _count: true }),
      prisma.review.aggregate({
        where: { ...active, status: "APPROVED" },
        _avg: { rating: true },
      }),
      prisma.review.groupBy({
        by: ["rating"],
        where: { ...active, status: "APPROVED" },
        _count: true,
      }),
      prisma.review.count({
        where: {
          ...active,
          createdAt: { gte: new Date(Date.now() - 30 * 86400000) },
        },
      }),
      prisma.review.count({ where: { ...active, images: { some: {} } } }),
      prisma.review.findMany({
        where: active,
        orderBy: { createdAt: "desc" },
        take: LATEST_COUNT,
        select: {
          id: true,
          reviewer: true,
          productName: true,
          rating: true,
          body: true,
          status: true,
          createdAt: true,
        },
      }),
      prisma.question.count({ where: { shop, status: "PENDING" } }),
    ]);
  return json({
    apiKey: process.env.SHOPIFY_API_KEY || "",
    settings,
    shop,
    counts: Object.fromEntries(groups.map((g) => [g.status, g._count])),
    average: average._avg.rating,
    distribution: [5, 4, 3, 2, 1].map((stars) => ({
      stars,
      count: ratings.find((row) => row.rating === stars)?._count || 0,
    })),
    recent,
    withPhotos,
    latest,
    openQuestions,
  });
};

export const action = async ({ request }) => {
  const {
    session: { shop },
  } = await authenticate.admin(request);
  const data = await boundedFormData(request);
  if (data.get("intent") !== "onboarding")
    return json({ error: "Unknown action." }, { status: 400 });
  const step = data.get("step");
  if (!["theme", "complete"].includes(step))
    return json({ error: "Invalid setup step." }, { status: 400 });
  await prisma.reviewSettings.update({
    where: { shop },
    data:
      step === "theme"
        ? { setupThemeConfirmedAt: new Date() }
        : { onboardingCompletedAt: new Date() },
  });
  return json({ message: "Setup progress saved." });
};

export default function Dashboard() {
  const {
    apiKey,
    settings,
    shop,
    counts = {},
    average,
    distribution = [],
    recent = 0,
    withPhotos = 0,
    latest = [],
    openQuestions = 0,
  } = useLoaderData();
  const allCount = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const published = counts.APPROVED || 0;
  const pending = counts.PENDING || 0;
  const maxBar = Math.max(1, ...distribution.map((row) => row.count));

  return (
    <Page
      title="Dashboard"
      subtitle="See how your reviews are doing and what needs your attention."
      primaryAction={{
        content: "Collect reviews",
        url: "/app/settings#collect-reviews",
      }}
      secondaryActions={[{ content: "All reviews", url: "/app/reviews" }]}
    >
      <TitleBar title="Dashboard" />
      <BlockStack gap="500">
        {!settings.onboardingCompletedAt ? (
          <OnboardingWizard
            settings={settings}
            shop={shop}
            apiKey={apiKey}
            reviewCount={allCount}
          />
        ) : null}
        <InlineGrid columns={{ xs: 1, sm: 2, lg: 4 }} gap="400">
          <Metric
            label="Average rating"
            value={average ? average.toFixed(1) : "–"}
            caption={`From ${published} published review${published === 1 ? "" : "s"}`}
          >
            {average ? <Stars rating={average} size="lg" /> : null}
          </Metric>
          <Metric
            label="Published reviews"
            value={published}
            caption={`${withPhotos} with photos`}
          />
          <Metric
            label="Awaiting moderation"
            value={pending}
            caption={pending ? null : "You're all caught up"}
          >
            {pending ? (
              <Button variant="plain" url="/app/reviews?status=PENDING">
                Review now
              </Button>
            ) : null}
          </Metric>
          <Metric
            label="New reviews"
            value={recent}
            caption="In the last 30 days"
          />
        </InlineGrid>
        <InlineGrid
          columns={{ xs: 1, md: ["twoThirds", "oneThird"] }}
          gap="400"
        >
          <Card>
            <BlockStack gap="400">
              <InlineStack align="space-between" blockAlign="center">
                <Text as="h2" variant="headingMd">
                  Latest reviews
                </Text>
                <Button variant="plain" url="/app/reviews">
                  View all
                </Button>
              </InlineStack>
              {latest.length ? (
                <BlockStack gap="300">
                  {latest.map((review, index) => (
                    <BlockStack gap="300" key={review.id}>
                      {index ? <Divider /> : null}
                      <InlineStack gap="300" wrap={false} blockAlign="start">
                        <Initial name={review.reviewer} />
                        <BlockStack gap="100">
                          <InlineStack gap="200" blockAlign="center">
                            <Text as="span" fontWeight="semibold">
                              {review.reviewer}
                            </Text>
                            <Stars rating={review.rating} />
                            <Badge tone={statusInfo[review.status]?.[1]}>
                              {statusInfo[review.status]?.[0] || review.status}
                            </Badge>
                          </InlineStack>
                          <Text as="p" tone="subdued" variant="bodySm">
                            {review.productName} ·{" "}
                            {formatDate(review.createdAt)}
                          </Text>
                          <Text as="p" truncate>
                            {review.body}
                          </Text>
                        </BlockStack>
                      </InlineStack>
                    </BlockStack>
                  ))}
                </BlockStack>
              ) : (
                <Text as="p" tone="subdued">
                  No reviews yet. Add the review widget to your theme, or import
                  reviews you already have.
                </Text>
              )}
            </BlockStack>
          </Card>
          <BlockStack gap="400">
            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between" blockAlign="center">
                  <Text as="h2" variant="headingMd">
                    Rating breakdown
                  </Text>
                  <Text as="span" tone="subdued">
                    Published
                  </Text>
                </InlineStack>
                <div className="reviewloom-dist">
                  {distribution.map((row) => (
                    <Link
                      key={row.stars}
                      to={`/app/reviews?rating=${row.stars}`}
                      className="reviewloom-dist__row"
                      aria-label={`Show ${row.stars}-star reviews`}
                    >
                      <span className="reviewloom-dist__label">
                        {row.stars} ★
                      </span>
                      <span className="reviewloom-dist__track">
                        <span
                          style={{ width: `${(row.count / maxBar) * 100}%` }}
                        />
                      </span>
                      <span className="reviewloom-dist__count">
                        {row.count}
                      </span>
                    </Link>
                  ))}
                </div>
              </BlockStack>
            </Card>
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">
                  Questions
                </Text>
                <Text as="p" tone="subdued">
                  {openQuestions
                    ? `${openQuestions} question${openQuestions === 1 ? "" : "s"} waiting for an answer.`
                    : "No questions are waiting for an answer."}
                </Text>
                <InlineStack>
                  <Button url="/app/questions">Open Q&amp;A</Button>
                </InlineStack>
              </BlockStack>
            </Card>
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">
                  Grow your reviews
                </Text>
                <BlockStack gap="200">
                  <Button
                    url="/app/settings#review-discount"
                    fullWidth
                    textAlign="start"
                  >
                    Reward reviewers
                  </Button>
                  <Button url="/app/import" fullWidth textAlign="start">
                    Import reviews
                  </Button>
                  <Button url="/app/settings" fullWidth textAlign="start">
                    Customize widgets
                  </Button>
                </BlockStack>
              </BlockStack>
            </Card>
          </BlockStack>
        </InlineGrid>
      </BlockStack>
    </Page>
  );
}
