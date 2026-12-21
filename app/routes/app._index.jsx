import { json } from "@remix-run/node";
import { useEffect, useState } from "react";
import { useFetcher, useLoaderData, useSearchParams } from "@remix-run/react";
import {
  Badge,
  Banner,
  BlockStack,
  Box,
  Button,
  Card,
  ChoiceList,
  Divider,
  EmptyState,
  IndexFilters,
  IndexTable,
  InlineGrid,
  InlineStack,
  Modal,
  Page,
  Text,
  TextField,
  Thumbnail,
  useIndexResourceState,
  useSetIndexFiltersMode,
} from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { boundedFormData } from "../security.server";
import { autoPublishEligibleReviews } from "../reviews.server";
import {
  inboxQuery,
  inboxWhere,
  moderateReviews,
  INBOX_SORTS,
  PAGE_SIZE,
} from "../review-workflow";
import { OnboardingWizard } from "../components/OnboardingWizard";
import { reviewFileIds, deleteReviewFiles } from "../review-photos.server";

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
  const filters = inboxQuery(new URL(request.url).searchParams);
  const where = inboxWhere(shop, filters);
  const [total, groups, average, ratings, recent, withPhotos] =
    await Promise.all([
      prisma.review.count({ where }),
      prisma.review.groupBy({
        by: ["status"],
        where: { shop, deletedAt: null },
        _count: true,
      }),
      prisma.review.aggregate({
        where: { shop, deletedAt: null, status: "APPROVED" },
        _avg: { rating: true },
      }),
      prisma.review.groupBy({
        by: ["rating"],
        where: { shop, deletedAt: null, status: "APPROVED" },
        _count: true,
      }),
      prisma.review.count({
        where: {
          shop,
          deletedAt: null,
          createdAt: { gte: new Date(Date.now() - 30 * 86400000) },
        },
      }),
      prisma.review.count({
        where: { shop, deletedAt: null, images: { some: {} } },
      }),
    ]);
  const page = Math.min(
    filters.page,
    Math.max(1, Math.ceil(total / PAGE_SIZE)),
  );
  const reviews = await prisma.review.findMany({
    where,
    orderBy: INBOX_SORTS[filters.sort],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    include: { images: { orderBy: { position: "asc" } } },
  });
  const events = reviews.length
    ? await prisma.reviewEvent.findMany({
        where: { shop, reviewId: { in: reviews.map(({ id }) => id) } },
        orderBy: { createdAt: "desc" },
        take: 200,
      })
    : [];
  return json({
    apiKey: process.env.SHOPIFY_API_KEY || "",
    reviews,
    events,
    settings,
    shop,
    filters: { ...filters, page },
    total,
    counts: Object.fromEntries(groups.map((g) => [g.status, g._count])),
    average: average._avg.rating,
    distribution: [5, 4, 3, 2, 1].map((stars) => ({
      stars,
      count: ratings.find((row) => row.rating === stars)?._count || 0,
    })),
    recent,
    withPhotos,
  });
};

export const action = async ({ request }) => {
  const {
    session: { shop },
  } = await authenticate.admin(request);
  const data = await boundedFormData(request);
  if (data.get("intent") === "onboarding") {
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
  }
  const ids = data.getAll("id");
  const intent = data.get("intent");
  const fileIds =
    intent === "delete-forever"
      ? await reviewFileIds(prisma, shop, {
          id: { in: ids.filter((id) => typeof id === "string") },
          deletedAt: { not: null },
        })
      : [];
  const result = await moderateReviews(prisma, {
    shop,
    ids,
    intent,
    status: data.get("status"),
  });
  if (result.ok && fileIds.length) await deleteReviewFiles(shop, fileIds);
  return json(result, { status: result.code || 200 });
};

const statusInfo = {
  PENDING: ["Pending", "attention"],
  APPROVED: ["Published", "success"],
  REJECTED: ["Rejected", "critical"],
};
const tabs = [
  { id: "ALL", content: "All" },
  ...Object.entries(statusInfo).map(([id, [content]]) => ({ id, content })),
];
const SORT_OPTIONS = [
  { label: "Date", value: "date desc", directionLabel: "Newest first" },
  { label: "Date", value: "date asc", directionLabel: "Oldest first" },
  { label: "Rating", value: "rating desc", directionLabel: "Highest first" },
  { label: "Rating", value: "rating asc", directionLabel: "Lowest first" },
];
const DAY_LABELS = { 7: "Last 7 days", 30: "Last 30 days", 90: "Last 90 days" };

function formatDate(value, withTime = false) {
  return new Date(value).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
    timeZone: "UTC",
  });
}

function Stars({ rating, size }) {
  const value = Math.max(0, Math.min(5, Number(rating) || 0));
  return (
    <span
      className={`reviewloom-stars${size ? ` reviewloom-stars--${size}` : ""}`}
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

function Initial({ name }) {
  return (
    <span className="reviewloom-avatar" aria-hidden="true">
      {(name || "?").trim().charAt(0) || "?"}
    </span>
  );
}

function Metric({ label, value, children, caption }) {
  return (
    <Card>
      <BlockStack gap="200">
        <Text as="h3" variant="bodyMd" tone="subdued">
          {label}
        </Text>
        <InlineStack gap="300" blockAlign="center" wrap={false}>
          <Text as="p" variant="heading2xl">
            {value}
          </Text>
          {children}
        </InlineStack>
        {caption ? (
          <Text as="p" variant="bodySm" tone="subdued">
            {caption}
          </Text>
        ) : null}
      </BlockStack>
    </Card>
  );
}

export default function Reviews() {
  const {
    apiKey,
    reviews,
    events,
    settings,
    shop,
    filters,
    total,
    counts,
    average,
    distribution = [],
    recent = 0,
    withPhotos = 0,
  } = useLoaderData();
  const fetcher = useFetcher();
  const [params, setParams] = useSearchParams();
  const [detail, setDetail] = useState(null);
  const [q, setQ] = useState(filters.q);
  const [product, setProduct] = useState(filters.product);
  const { mode, setMode } = useSetIndexFiltersMode();
  const {
    selectedResources,
    allResourcesSelected,
    handleSelectionChange,
    clearSelection,
  } = useIndexResourceState(reviews);
  const busy = fetcher.state !== "idle";
  useEffect(() => {
    clearSelection();
    setDetail(null);
  }, [reviews]);
  useEffect(() => {
    setQ(filters.q);
    setProduct(filters.product);
  }, [filters.q, filters.product]);
  const change = (updates) => {
    const next = new URLSearchParams(params);
    Object.entries(updates).forEach(([key, value]) =>
      value ? next.set(key, value) : next.delete(key),
    );
    if (!("page" in updates)) next.delete("page");
    setParams(next);
  };
  useEffect(() => {
    if (q === filters.q && product === filters.product) return undefined;
    const timer = setTimeout(
      () => change({ q: q.trim(), product: product.trim() }),
      400,
    );
    return () => clearTimeout(timer);
  }, [q, product]);
  const submit = (intent, status, ids = selectedResources) => {
    const data = new FormData();
    data.set("intent", intent);
    if (status) data.set("status", status);
    ids.forEach((id) => data.append("id", id));
    fetcher.submit(data, { method: "post" });
  };
  const allCount = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const published = counts.APPROVED || 0;
  const pending = counts.PENDING || 0;
  const activeDetail = reviews.find((r) => r.id === detail);
  const selectedTab = Math.max(
    0,
    tabs.findIndex((t) => t.id === filters.status),
  );
  const filterControls = [
    {
      key: "rating",
      label: "Rating",
      shortcut: true,
      filter: (
        <ChoiceList
          title="Rating"
          titleHidden
          choices={[5, 4, 3, 2, 1].map((n) => ({
            label: `${n} star${n === 1 ? "" : "s"}`,
            value: String(n),
          }))}
          selected={filters.rating ? [String(filters.rating)] : []}
          onChange={(value) => change({ rating: value[0] || "" })}
        />
      ),
    },
    {
      key: "days",
      label: "Date",
      shortcut: true,
      filter: (
        <ChoiceList
          title="Date"
          titleHidden
          choices={[7, 30, 90].map((n) => ({
            label: DAY_LABELS[n],
            value: String(n),
          }))}
          selected={filters.days ? [String(filters.days)] : []}
          onChange={(value) => change({ days: value[0] || "" })}
        />
      ),
    },
    {
      key: "product",
      label: "Product",
      shortcut: true,
      filter: (
        <TextField
          label="Product name"
          labelHidden
          value={product}
          onChange={setProduct}
          placeholder="Product name contains"
          autoComplete="off"
        />
      ),
    },
  ];
  const appliedFilters = [
    filters.rating && {
      key: "rating",
      label: `${filters.rating} star${filters.rating === 1 ? "" : "s"}`,
      onRemove: () => change({ rating: "" }),
    },
    filters.days && {
      key: "days",
      label: DAY_LABELS[filters.days],
      onRemove: () => change({ days: "" }),
    },
    filters.product && {
      key: "product",
      label: `Product: ${filters.product}`,
      onRemove: () => {
        setProduct("");
        change({ product: "" });
      },
    },
  ].filter(Boolean);
  const maxBar = Math.max(1, ...distribution.map((row) => row.count));
  const selectedCount = allResourcesSelected ? "All" : selectedResources.length;
  const pageEnd = Math.min(filters.page * PAGE_SIZE, total);

  return (
    <Page
      title="Reviews"
      subtitle="Moderate and publish what customers say about your products."
      primaryAction={{
        content: "Collect reviews",
        url: "/app/settings#collect-reviews",
      }}
      secondaryActions={[
        { content: "Import / export", url: "/app/import" },
        { content: "Trash", url: "/app/trash" },
      ]}
    >
      <TitleBar title="Reviews" />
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
              <Button
                variant="plain"
                onClick={() => change({ status: "PENDING" })}
              >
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
                  Rating breakdown
                </Text>
                <Text as="span" tone="subdued">
                  Published reviews
                </Text>
              </InlineStack>
              <div className="reviewloom-dist">
                {distribution.map((row) => (
                  <button
                    type="button"
                    key={row.stars}
                    className={`reviewloom-dist__row${filters.rating === row.stars ? " is-active" : ""}`}
                    onClick={() =>
                      change({
                        rating:
                          filters.rating === row.stars ? "" : String(row.stars),
                      })
                    }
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
                    <span className="reviewloom-dist__count">{row.count}</span>
                  </button>
                ))}
              </div>
            </BlockStack>
          </Card>
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">
                Grow your reviews
              </Text>
              <Text as="p" tone="subdued">
                Share a review link or QR code, import reviews from another app,
                or adjust how widgets look on your store.
              </Text>
              <BlockStack gap="200">
                <Button
                  url="/app/settings#collect-reviews"
                  fullWidth
                  textAlign="start"
                >
                  Share a review link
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
        </InlineGrid>
        <div aria-live="polite">
          {fetcher.data?.message ? (
            <Banner tone="success">{fetcher.data.message}</Banner>
          ) : null}
          {fetcher.data?.error ? (
            <Banner tone="critical">{fetcher.data.error}</Banner>
          ) : null}
        </div>
        <Card padding="0">
          <IndexFilters
            sortOptions={SORT_OPTIONS}
            sortSelected={[filters.sort || "date desc"]}
            onSort={(value) =>
              change({ sort: value[0] === "date desc" ? "" : value[0] })
            }
            queryValue={q}
            queryPlaceholder="Search by customer, product or review text"
            onQueryChange={setQ}
            onQueryClear={() => setQ("")}
            cancelAction={{
              onAction: () => {
                setQ("");
                setProduct("");
              },
            }}
            tabs={tabs.map((tab, index) => ({
              id: tab.id,
              index,
              content: `${tab.content} (${tab.id === "ALL" ? allCount : counts[tab.id] || 0})`,
              onAction: () => {},
              isLocked: true,
            }))}
            selected={selectedTab}
            onSelect={(index) =>
              change({ status: tabs[index].id === "ALL" ? "" : tabs[index].id })
            }
            canCreateNewView={false}
            filters={filterControls}
            appliedFilters={appliedFilters}
            onClearAll={() => {
              setQ("");
              setProduct("");
              setParams(
                filters.status !== "ALL"
                  ? new URLSearchParams({ status: filters.status })
                  : new URLSearchParams(),
              );
            }}
            mode={mode}
            setMode={setMode}
            loading={busy}
          />
          <IndexTable
            resourceName={{ singular: "review", plural: "reviews" }}
            itemCount={reviews.length}
            selectedItemsCount={selectedCount}
            onSelectionChange={handleSelectionChange}
            headings={[
              { title: "Review" },
              { title: "Product" },
              { title: "Rating" },
              { title: "Photos" },
              { title: "Date" },
              { title: "Status" },
            ]}
            promotedBulkActions={[
              {
                content: "Publish",
                onAction: () => submit("moderate", "APPROVED"),
              },
              {
                content: "Reject",
                onAction: () => submit("moderate", "REJECTED"),
              },
            ]}
            bulkActions={[
              {
                content: "Move to pending",
                onAction: () => submit("moderate", "PENDING"),
              },
              {
                content: "Move to trash",
                destructive: true,
                onAction: () => submit("delete"),
              },
            ]}
            emptyState={
              <EmptyState
                heading={
                  allCount
                    ? "No reviews match"
                    : "Your first review starts here"
                }
                action={
                  allCount
                    ? {
                        content: "Clear filters",
                        onAction: () => {
                          setQ("");
                          setProduct("");
                          setParams(new URLSearchParams());
                        },
                      }
                    : {
                        content: "Collect reviews",
                        url: "/app/settings#collect-reviews",
                      }
                }
                secondaryAction={
                  allCount
                    ? undefined
                    : { content: "Import reviews", url: "/app/import" }
                }
                image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
              >
                <p>
                  {allCount
                    ? "Try another search, or clear the filters."
                    : "Share a review link with customers or import reviews you already have."}
                </p>
              </EmptyState>
            }
            pagination={{
              hasPrevious: filters.page > 1,
              hasNext: filters.page * PAGE_SIZE < total,
              onPrevious: () => change({ page: String(filters.page - 1) }),
              onNext: () => change({ page: String(filters.page + 1) }),
              label: total
                ? `${(filters.page - 1) * PAGE_SIZE + 1}–${pageEnd} of ${total}`
                : "",
            }}
          >
            {reviews.map((review, index) => {
              const thumb = [
                review.imageUrl,
                ...(review.images || []).map((i) => i.url),
              ].find((url) => url && /^https:\/\//i.test(url));
              const photoCount =
                (review.images || []).length + (review.imageUrl ? 1 : 0);
              return (
                <IndexTable.Row
                  id={review.id}
                  key={review.id}
                  position={index}
                  selected={selectedResources.includes(review.id)}
                  onClick={() => setDetail(review.id)}
                >
                  <IndexTable.Cell>
                    <div className="reviewloom-cell-review">
                      <Initial name={review.reviewer} />
                      <div>
                        <Text as="span" fontWeight="semibold">
                          {review.reviewer}
                        </Text>
                        <p className="reviewloom-review-excerpt">
                          {review.body}
                        </p>
                      </div>
                    </div>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <div className="reviewloom-cell-product">
                      <Text as="span">{review.productName}</Text>
                      {review.source === "import" ? (
                        <Badge size="small">Imported</Badge>
                      ) : null}
                    </div>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <Stars rating={review.rating} />
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    {thumb ? (
                      <InlineStack gap="100" blockAlign="center" wrap={false}>
                        <Thumbnail source={thumb} alt="" size="small" />
                        {photoCount > 1 ? (
                          <Text as="span" tone="subdued" variant="bodySm">
                            +{photoCount - 1}
                          </Text>
                        ) : null}
                      </InlineStack>
                    ) : (
                      <Text as="span" tone="subdued">
                        –
                      </Text>
                    )}
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <Text as="span" tone="subdued">
                      {formatDate(review.createdAt)}
                    </Text>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <Badge tone={statusInfo[review.status]?.[1]}>
                      {statusInfo[review.status]?.[0] || review.status}
                    </Badge>
                  </IndexTable.Cell>
                </IndexTable.Row>
              );
            })}
          </IndexTable>
        </Card>
        <Box paddingBlockEnd="400">
          <Text as="p" tone="subdued" alignment="center">
            Publish genuine feedback of every rating. Deleted reviews can be
            recovered from trash for 30 days.
          </Text>
        </Box>
      </BlockStack>
      <Modal
        open={Boolean(activeDetail)}
        onClose={() => setDetail(null)}
        title={activeDetail ? activeDetail.productName : "Review"}
        primaryAction={
          activeDetail && activeDetail.status !== "APPROVED"
            ? {
                content: "Publish",
                loading: busy,
                onAction: () =>
                  submit("moderate", "APPROVED", [activeDetail.id]),
              }
            : undefined
        }
        secondaryActions={
          activeDetail
            ? [
                activeDetail.status !== "REJECTED"
                  ? {
                      content: "Reject",
                      disabled: busy,
                      onAction: () =>
                        submit("moderate", "REJECTED", [activeDetail.id]),
                    }
                  : null,
                activeDetail.status !== "PENDING"
                  ? {
                      content: "Move to pending",
                      disabled: busy,
                      onAction: () =>
                        submit("moderate", "PENDING", [activeDetail.id]),
                    }
                  : null,
                {
                  content: "Move to trash",
                  destructive: true,
                  disabled: busy,
                  onAction: () => submit("delete", null, [activeDetail.id]),
                },
              ].filter(Boolean)
            : undefined
        }
      >
        {activeDetail ? (
          <Modal.Section>
            <BlockStack gap="400">
              <InlineStack align="space-between" blockAlign="start">
                <div className="reviewloom-cell-review">
                  <Initial name={activeDetail.reviewer} />
                  <div>
                    <Text as="p" fontWeight="semibold">
                      {activeDetail.reviewer}
                    </Text>
                    <Text as="p" tone="subdued" variant="bodySm">
                      {formatDate(activeDetail.createdAt)} ·{" "}
                      {activeDetail.source === "import"
                        ? "Imported"
                        : "Storefront"}
                    </Text>
                  </div>
                </div>
                <Badge tone={statusInfo[activeDetail.status]?.[1]}>
                  {statusInfo[activeDetail.status]?.[0]}
                </Badge>
              </InlineStack>
              <Stars rating={activeDetail.rating} size="lg" />
              <Text as="p">
                <span className="reviewloom-review-body">
                  {activeDetail.body}
                </span>
              </Text>
              <div className="reviewloom-photo-grid">
                {[
                  activeDetail.imageUrl,
                  ...activeDetail.images.map((i) => i.url),
                ]
                  .filter(Boolean)
                  .filter((url) => /^https:\/\//i.test(url))
                  .map((url, index) => (
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      key={`${url}-${index}`}
                    >
                      <img
                        src={url}
                        alt={`Customer upload ${index + 1}`}
                        loading="lazy"
                        width="120"
                        height="120"
                      />
                    </a>
                  ))}
              </div>
              {activeDetail.discountCode ? (
                <Text as="p" tone="subdued">
                  Reward code given: {activeDetail.discountCode}
                </Text>
              ) : null}
              <Divider />
              <Text as="h3" variant="headingSm">
                Activity
              </Text>
              <ul className="reviewloom-timeline">
                <li>
                  <span>Submitted</span>
                  <Text as="span" tone="subdued" variant="bodySm">
                    {formatDate(activeDetail.createdAt, true)} UTC
                  </Text>
                </li>
                {events
                  .filter((e) => e.reviewId === activeDetail.id)
                  .slice()
                  .reverse()
                  .map((e) => (
                    <li key={e.id}>
                      <span>
                        {(
                          statusInfo[e.action]?.[0] ||
                          e.action.replaceAll("_", " ").toLowerCase()
                        ).replace(/^./, (c) => c.toUpperCase())}
                      </span>
                      <Text as="span" tone="subdued" variant="bodySm">
                        {formatDate(e.createdAt, true)} UTC
                      </Text>
                    </li>
                  ))}
              </ul>
            </BlockStack>
          </Modal.Section>
        ) : null}
      </Modal>
    </Page>
  );
}
