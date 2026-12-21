import { json } from "@remix-run/node";
import { useLoaderData, useSearchParams } from "@remix-run/react";
import {
  Badge,
  BlockStack,
  Box,
  Button,
  ButtonGroup,
  Card,
  DataTable,
  InlineGrid,
  InlineStack,
  Page,
  Text,
} from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

const PERIODS = [7, 30, 90, 365];
const DAY = 86400000;

export const loader = async ({ request }) => {
  const {
    session: { shop },
  } = await authenticate.admin(request);
  const value = Number(new URL(request.url).searchParams.get("days"));
  const days = PERIODS.includes(value) ? value : 30;
  const end = new Date();
  end.setUTCHours(24, 0, 0, 0);
  const start = new Date(end.getTime() - days * DAY);
  const previous = new Date(start.getTime() - days * DAY);
  const createdAt = { gte: start, lt: end };
  const where = { shop, deletedAt: null, createdAt };
  const priorWhere = {
    shop,
    deletedAt: null,
    createdAt: { gte: previous, lt: start },
  };
  const [
    current,
    prior,
    statuses,
    ratings,
    sources,
    withPhotos,
    rewards,
    votes,
    dailyRows,
    products,
    attention,
    questions,
  ] = await Promise.all([
    prisma.review.aggregate({ where, _count: true, _avg: { rating: true } }),
    prisma.review.aggregate({
      where: priorWhere,
      _count: true,
      _avg: { rating: true },
    }),
    prisma.review.groupBy({ by: ["status"], where, _count: true }),
    prisma.review.groupBy({ by: ["rating"], where, _count: true }),
    prisma.review.groupBy({ by: ["source"], where, _count: true }),
    prisma.review.count({ where: { ...where, images: { some: {} } } }),
    prisma.review.count({ where: { ...where, discountCode: { not: null } } }),
    prisma.reviewVote.count({ where: { createdAt, review: { shop } } }),
    prisma.$queryRaw`SELECT to_char("createdAt", 'YYYY-MM-DD') AS day, COUNT(*)::int AS count, AVG(rating)::float AS average FROM "Review" WHERE shop = ${shop} AND "deletedAt" IS NULL AND "createdAt" >= ${start} AND "createdAt" < ${end} GROUP BY day ORDER BY day`,
    prisma.review.groupBy({
      by: ["productId", "productName"],
      where,
      _count: true,
      _avg: { rating: true },
      orderBy: { _count: { productId: "desc" } },
      take: 10,
    }),
    prisma.review.groupBy({
      by: ["productId", "productName"],
      where,
      _count: true,
      _avg: { rating: true },
      having: { rating: { _avg: { lt: 3.5 } } },
      orderBy: { _avg: { rating: "asc" } },
      take: 5,
    }),
    prisma.$queryRaw`SELECT COUNT(*)::int AS asked, COUNT("answeredAt")::int AS answered, AVG(EXTRACT(EPOCH FROM ("answeredAt" - "createdAt")) / 3600)::float AS hours FROM "Question" WHERE shop = ${shop} AND "createdAt" >= ${start} AND "createdAt" < ${end}`,
  ]);

  // Daily bars up to 90 days; weekly bars for the 12-month view.
  const bucketDays = days > 90 ? 7 : 1;
  const buckets = Array.from(
    { length: Math.ceil(days / bucketDays) },
    (_, i) => {
      const from = new Date(start.getTime() + i * bucketDays * DAY);
      const to = new Date(
        Math.min(end.getTime(), from.getTime() + bucketDays * DAY),
      );
      const rows = dailyRows.filter((row) => {
        const time = Date.parse(`${row.day}T00:00:00Z`);
        return time >= from.getTime() && time < to.getTime();
      });
      const count = rows.reduce((sum, row) => sum + row.count, 0);
      const total = rows.reduce(
        (sum, row) => sum + (row.average || 0) * row.count,
        0,
      );
      return {
        day: from.toISOString().slice(0, 10),
        count,
        average: count ? total / count : null,
      };
    },
  );
  const byKey = (rows, key) =>
    Object.fromEntries(rows.map((row) => [row[key], row._count]));
  const q = questions[0] || {};
  return json({
    days,
    bucketDays,
    current: current._count,
    average: current._avg.rating,
    prior: prior._count,
    priorAverage: prior._avg.rating,
    statuses: byKey(statuses, "status"),
    ratings: [5, 4, 3, 2, 1].map((stars) => ({
      stars,
      count: byKey(ratings, "rating")[stars] || 0,
    })),
    sources: byKey(sources, "source"),
    withPhotos,
    rewards,
    votes,
    daily: buckets,
    products: products.map((p) => ({
      name: p.productName,
      count: p._count,
      average: p._avg.rating,
    })),
    attention: attention.map((p) => ({
      name: p.productName,
      count: p._count,
      average: p._avg.rating,
    })),
    questions: {
      asked: q.asked || 0,
      answered: q.answered || 0,
      hours: q.hours ?? null,
    },
  });
};

const percent = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);
const formatDay = (day, withYear = false) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });

function Stars({ rating }) {
  const value = Math.max(0, Math.min(5, Number(rating) || 0));
  return (
    <span
      className="reviewloom-stars"
      style={{ "--fill": `${value * 20}%` }}
      role="img"
      aria-label={`${Number(value.toFixed(1))} out of 5 stars`}
    >
      <span aria-hidden="true">★★★★★</span>
      <span aria-hidden="true" className="reviewloom-stars__fill">
        ★★★★★
      </span>
    </span>
  );
}

function Trend({ delta, suffix = "%" }) {
  if (delta === null || Number.isNaN(delta)) return null;
  const rounded = suffix === "%" ? Math.round(delta) : Number(delta.toFixed(1));
  return (
    <Badge
      tone={rounded > 0 ? "success" : rounded < 0 ? "critical" : undefined}
    >
      {`${rounded > 0 ? "↑ " : rounded < 0 ? "↓ " : ""}${Math.abs(rounded)}${suffix}`}
    </Badge>
  );
}

function Metric({ label, value, trend, caption }) {
  return (
    <Card>
      <BlockStack gap="200">
        <Text as="h3" variant="bodyMd" tone="subdued">
          {label}
        </Text>
        <InlineStack gap="200" blockAlign="center" wrap={false}>
          <Text as="p" variant="heading2xl">
            {value}
          </Text>
          {trend}
        </InlineStack>
        <Text as="p" variant="bodySm" tone="subdued">
          {caption}
        </Text>
      </BlockStack>
    </Card>
  );
}

function Split({ rows }) {
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  return (
    <BlockStack gap="300">
      <div
        className="reviewloom-split"
        role="img"
        aria-label={rows
          .map((row) => `${row.label} ${percent(row.value, total)}%`)
          .join(", ")}
      >
        {total ? (
          rows.map((row) =>
            row.value ? (
              <span
                key={row.label}
                style={{
                  width: `${(row.value / total) * 100}%`,
                  background: row.color,
                }}
              />
            ) : null,
          )
        ) : (
          <span style={{ width: "100%", background: "#ebebeb" }} />
        )}
      </div>
      <InlineStack gap="400" wrap>
        {rows.map((row) => (
          <InlineStack
            key={row.label}
            gap="150"
            blockAlign="center"
            wrap={false}
          >
            <span
              className="reviewloom-dot"
              style={{ background: row.color }}
            />
            <Text as="span" variant="bodySm">
              {row.label}
            </Text>
            <Text as="span" variant="bodySm" tone="subdued">
              {`${row.value} (${percent(row.value, total)}%)`}
            </Text>
          </InlineStack>
        ))}
      </InlineStack>
    </BlockStack>
  );
}

export default function Analytics() {
  const data = useLoaderData();
  const {
    days,
    current,
    average,
    prior,
    priorAverage = null,
    daily,
    products,
    bucketDays = 1,
    statuses = {},
    ratings = [],
    sources = {},
    withPhotos = 0,
    rewards = 0,
    votes = 0,
    attention = [],
    questions = { asked: 0, answered: 0, hours: null },
  } = data;
  const approved = statuses.APPROVED ?? data.approved ?? 0;
  const pending = statuses.PENDING || 0;
  const [, setParams] = useSearchParams();
  const max = Math.max(1, ...daily.map((d) => d.count));
  const periodLabel = days === 365 ? "12 months" : `${days} days`;
  const ratingCount = (stars) =>
    ratings.find((row) => row.stars === stars)?.count || 0;
  const positive = ratingCount(5) + ratingCount(4);
  const neutral = ratingCount(3);
  const negative = ratingCount(2) + ratingCount(1);
  const ratingMax = Math.max(1, ...ratings.map((row) => row.count));
  const responseTime =
    questions.hours === null || questions.hours === undefined
      ? "–"
      : questions.hours < 24
        ? `${Math.max(1, Math.round(questions.hours))} h`
        : `${Math.round(questions.hours / 24)} d`;

  const activeBuckets = daily.filter((d) => d.count > 0).reverse();
  return (
    <Page
      title="Analytics"
      subtitle="How many reviews you collect, what customers think, and which products need attention."
    >
      <TitleBar title="Analytics" />
      <BlockStack gap="500">
        <InlineStack align="space-between" blockAlign="center" gap="300">
          <Text as="p" tone="subdued">
            {`Last ${periodLabel} · ${formatDay(daily[0].day, true)} to ${formatDay(daily[daily.length - 1].day, true)} (UTC)`}
          </Text>
          <ButtonGroup variant="segmented">
            {[
              [7, "7 days"],
              [30, "30 days"],
              [90, "90 days"],
              [365, "12 months"],
            ].map(([period, label]) => (
              <Button
                key={period}
                pressed={days === period}
                onClick={() => setParams({ days: String(period) })}
              >
                {label}
              </Button>
            ))}
          </ButtonGroup>
        </InlineStack>

        <InlineGrid columns={{ xs: 1, sm: 2, lg: 4 }} gap="400">
          <Metric
            label="Reviews received"
            value={current}
            trend={
              <Trend delta={prior ? ((current - prior) / prior) * 100 : null} />
            }
            caption={
              prior
                ? `${prior} in the previous ${periodLabel}`
                : "None in the previous period"
            }
          />
          <Metric
            label="Average rating"
            value={average ? average.toFixed(1) : "–"}
            trend={
              average && priorAverage ? (
                <Trend delta={average - priorAverage} suffix="" />
              ) : null
            }
            caption={
              average ? <Stars rating={average} /> : "No ratings in this period"
            }
          />
          <Metric
            label="Published"
            value={`${percent(approved, current)}%`}
            caption={`${approved} published · ${pending} waiting for you`}
          />
          <Metric
            label="Photo reviews"
            value={`${percent(withPhotos, current)}%`}
            caption={`${withPhotos} review${withPhotos === 1 ? "" : "s"} with photos`}
          />
        </InlineGrid>

        <Card>
          <BlockStack gap="400">
            <InlineStack align="space-between" blockAlign="center">
              <Text as="h2" variant="headingMd">
                Reviews over time
              </Text>
              <Text as="span" variant="bodySm" tone="subdued">
                {`${bucketDays === 7 ? "Per week" : "Per day"} · highest ${max}`}
              </Text>
            </InlineStack>
            {current ? (
              <div className="reviewloom-chart">
                <div className="reviewloom-chart__axis" aria-hidden="true">
                  <span>{max}</span>
                  <span>{Math.round(max / 2)}</span>
                  <span>0</span>
                </div>
                <div
                  className="reviewloom-bar-chart"
                  role="img"
                  aria-label={`${current} reviews over the last ${periodLabel}. Exact numbers are in the table below.`}
                >
                  {daily.map((d) => (
                    <div
                      key={d.day}
                      className="reviewloom-bar"
                      style={{
                        height: `${Math.max(d.count ? 4 : 1, (d.count / max) * 100)}%`,
                      }}
                      data-empty={d.count ? undefined : "true"}
                    >
                      <span className="reviewloom-bar__tip">
                        {`${formatDay(d.day)}${bucketDays === 7 ? " week" : ""}: ${d.count} review${d.count === 1 ? "" : "s"}${d.average ? ` · ${d.average.toFixed(1)}★` : ""}`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <Box paddingBlock="800">
                <Text as="p" tone="subdued" alignment="center">
                  No reviews were received in this period.
                </Text>
              </Box>
            )}
            <InlineStack align="space-between">
              <Text as="span" variant="bodySm" tone="subdued">
                {formatDay(daily[0].day)}
              </Text>
              <Text as="span" variant="bodySm" tone="subdued">
                {formatDay(daily[Math.floor(daily.length / 2)].day)}
              </Text>
              <Text as="span" variant="bodySm" tone="subdued">
                {formatDay(daily[daily.length - 1].day)}
              </Text>
            </InlineStack>
            <details className="reviewloom-details">
              <summary>
                {bucketDays === 7
                  ? "See weekly breakdown"
                  : "See daily breakdown"}
              </summary>
              {activeBuckets.length ? (
                <DataTable
                  columnContentTypes={["text", "numeric", "numeric"]}
                  headings={[
                    bucketDays === 7 ? "Week of" : "Date",
                    "Reviews",
                    "Average rating",
                  ]}
                  rows={activeBuckets.map((d) => [
                    formatDay(d.day, true),
                    d.count,
                    d.average ? d.average.toFixed(1) : "–",
                  ])}
                  footerContent={`Newest first. ${bucketDays === 7 ? "Weeks" : "Days"} with no reviews are left out. Dates are in UTC.`}
                />
              ) : (
                <Text as="p" tone="subdued">
                  No reviews in this period.
                </Text>
              )}
            </details>
          </BlockStack>
        </Card>

        <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
          <Card>
            <BlockStack gap="400">
              <Text as="h2" variant="headingMd">
                Rating mix
              </Text>
              <div className="reviewloom-dist">
                {ratings.map((row) => (
                  <div
                    key={row.stars}
                    className="reviewloom-dist__row"
                    style={{ cursor: "default" }}
                  >
                    <span className="reviewloom-dist__label">
                      {row.stars} ★
                    </span>
                    <span className="reviewloom-dist__track">
                      <span
                        style={{ width: `${(row.count / ratingMax) * 100}%` }}
                      />
                    </span>
                    <span className="reviewloom-dist__count">
                      {`${row.count} · ${percent(row.count, current)}%`}
                    </span>
                  </div>
                ))}
              </div>
            </BlockStack>
          </Card>
          <Card>
            <BlockStack gap="500">
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">
                  Customer sentiment
                </Text>
                <Split
                  rows={[
                    {
                      label: "Positive (4–5★)",
                      value: positive,
                      color: "#29845a",
                    },
                    { label: "Neutral (3★)", value: neutral, color: "#e8b13a" },
                    {
                      label: "Negative (1–2★)",
                      value: negative,
                      color: "#d72c0d",
                    },
                  ]}
                />
              </BlockStack>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">
                  Where reviews came from
                </Text>
                <Split
                  rows={[
                    {
                      label: "Storefront",
                      value: sources.storefront || 0,
                      color: "#005bd3",
                    },
                    {
                      label: "Imported",
                      value: sources.import || 0,
                      color: "#8a8a8a",
                    },
                  ]}
                />
              </BlockStack>
            </BlockStack>
          </Card>
        </InlineGrid>

        <InlineGrid columns={{ xs: 1, sm: 2, lg: 4 }} gap="400">
          <Metric
            label="Helpful votes"
            value={votes}
            caption="Shoppers who found a review helpful"
          />
          <Metric
            label="Reward codes given"
            value={rewards}
            caption="Discount codes given to reviewers"
          />
          <Metric
            label="Questions asked"
            value={questions.asked}
            caption={`${percent(questions.answered, questions.asked)}% answered`}
          />
          <Metric
            label="Answer time"
            value={responseTime}
            caption="Average time to answer a question"
          />
        </InlineGrid>

        <InlineGrid
          columns={{ xs: 1, md: ["twoThirds", "oneThird"] }}
          gap="400"
        >
          <Card padding="0">
            <Box padding="400">
              <Text as="h2" variant="headingMd">
                Top products
              </Text>
            </Box>
            {products.length ? (
              <DataTable
                columnContentTypes={["text", "numeric", "text"]}
                headings={["Product", "Reviews", "Average rating"]}
                rows={products.map((p) => [
                  p.name,
                  p.count,
                  <InlineStack
                    key={p.name}
                    gap="200"
                    blockAlign="center"
                    wrap={false}
                  >
                    <Stars rating={p.average} />
                    <Text as="span" variant="bodySm" tone="subdued">
                      {p.average?.toFixed(1) || "–"}
                    </Text>
                  </InlineStack>,
                ])}
              />
            ) : (
              <Box padding="400" paddingBlockStart="0">
                <Text as="p" tone="subdued">
                  Product insights appear once reviews arrive.
                </Text>
              </Box>
            )}
          </Card>
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">
                Needs attention
              </Text>
              <Text as="p" variant="bodySm" tone="subdued">
                Products averaging under 3.5 stars in this period.
              </Text>
              {attention.length ? (
                attention.map((p) => (
                  <InlineStack
                    key={p.name}
                    align="space-between"
                    blockAlign="center"
                    gap="200"
                    wrap={false}
                  >
                    <BlockStack gap="050">
                      <Text as="span" fontWeight="medium">
                        {p.name}
                      </Text>
                      <Text as="span" variant="bodySm" tone="subdued">
                        {`${p.count} review${p.count === 1 ? "" : "s"}`}
                      </Text>
                    </BlockStack>
                    <Badge tone="critical">{`${p.average.toFixed(1)}★`}</Badge>
                  </InlineStack>
                ))
              ) : (
                <Text as="p" tone="subdued">
                  No products are below 3.5 stars.
                </Text>
              )}
            </BlockStack>
          </Card>
        </InlineGrid>
      </BlockStack>
    </Page>
  );
}
