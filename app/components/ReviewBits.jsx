import { BlockStack, Card, InlineStack, Text } from "@shopify/polaris";

export const statusInfo = {
  PENDING: ["Pending", "attention"],
  APPROVED: ["Published", "success"],
  REJECTED: ["Rejected", "critical"],
};

export function formatDate(value, withTime = false) {
  return new Date(value).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
    timeZone: "UTC",
  });
}

export function Stars({ rating, size }) {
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

export function Initial({ name }) {
  return (
    <span className="reviewloom-avatar" aria-hidden="true">
      {(name || "?").trim().charAt(0) || "?"}
    </span>
  );
}

export function Metric({ label, value, children, caption }) {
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
