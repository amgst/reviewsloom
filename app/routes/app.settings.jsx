import { useState } from "react";
import { json } from "@remix-run/node";
import {
  Form,
  useActionData,
  useLoaderData,
  useNavigation,
} from "@remix-run/react";
import {
  Badge,
  BlockStack,
  Box,
  Button,
  Card,
  Checkbox,
  InlineGrid,
  InlineStack,
  Layout,
  Page,
  RadioButton,
  Select,
  Text,
  TextField,
} from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { boundedFormData } from "../security.server";
import { settingsInput } from "../settings-validation";
import { ThemeSetupGuide } from "../components/ThemeSetupGuide";

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const settings = await prisma.reviewSettings.upsert({
    where: { shop: session.shop },
    create: { shop: session.shop },
    update: {},
  });
  return json({
    settings,
    shop: session.shop,
    apiKey: process.env.SHOPIFY_API_KEY || "",
  });
};

export const action = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const formData = await boundedFormData(request);

  let data;
  try {
    data = settingsInput(formData);
  } catch (error) {
    return json({ error: error.message }, { status: 400 });
  }
  await prisma.reviewSettings.upsert({
    where: { shop: session.shop },
    create: { shop: session.shop, ...data },
    update: data,
  });
  return json({ saved: true });
};

function CollectTile({ title, status, tone, description, children }) {
  return (
    <Box
      borderWidth="025"
      borderColor="border"
      borderRadius="300"
      padding="400"
    >
      <BlockStack gap="300">
        <InlineStack align="space-between" blockAlign="center" gap="200">
          <Text as="h3" variant="headingMd">
            {title}
          </Text>
          {status ? <Badge tone={tone}>{status}</Badge> : null}
        </InlineStack>
        <Text as="p" tone="subdued">
          {description}
        </Text>
        <InlineStack gap="200" blockAlign="center">
          {children}
        </InlineStack>
      </BlockStack>
    </Box>
  );
}

export default function Settings() {
  const { settings, shop, apiKey } = useLoaderData();
  const actionData = useActionData();
  const navigation = useNavigation();
  const [accentColor, setAccentColor] = useState(settings.accentColor);
  const [starStyle, setStarStyle] = useState(settings.starStyle);
  const [alignment, setAlignment] = useState(settings.alignment);
  const [reviewFormOn, setReviewFormOn] = useState(settings.reviewFormOn);
  const [autoPublishThreshold, setAutoPublishThreshold] = useState(
    settings.autoPublishThreshold || "disabled",
  );
  const discountOn = ["10", "20"].includes(settings.reviewDiscountPercent);
  const [reviewDiscountPercent, setReviewDiscountPercent] = useState(
    settings.reviewDiscountPercent || "none",
  );

  return (
    <Page
      title="Settings"
      subtitle="Make TrustLoom feel at home in your store."
    >
      <TitleBar title="Settings" />
      <Layout>
        <Layout.Section>
          <BlockStack gap="500">
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingLg">
                  Add reviews to your theme
                </Text>
                <ThemeSetupGuide shop={shop} apiKey={apiKey} />
              </BlockStack>
            </Card>
            <div id="collect-reviews">
              <Card>
                <BlockStack gap="400">
                  <BlockStack gap="100">
                    <Text as="h2" variant="headingLg">
                      Collect reviews
                    </Text>
                    <Text as="p" tone="subdued">
                      Ways to get more reviews from your customers.
                    </Text>
                  </BlockStack>
                  <InlineGrid columns={{ xs: 1, md: 3 }} gap="400">
                    <CollectTile
                      title="Review form"
                      status={settings.reviewFormOn ? "On" : "Paused"}
                      tone={settings.reviewFormOn ? "success" : "attention"}
                      description="Shoppers leave a rating, text and photos right on your product pages."
                    >
                      <Button url="#review-collection">
                        {settings.reviewFormOn ? "Manage" : "Turn on"}
                      </Button>
                    </CollectTile>
                    <CollectTile
                      title="Reward reviewers"
                      status={
                        discountOn
                          ? `${settings.reviewDiscountPercent}% off`
                          : "Off"
                      }
                      tone={discountOn ? "success" : undefined}
                      description="Thank each reviewer with a one-time discount code for their next order."
                    >
                      <Button url="#review-discount">
                        {discountOn ? "Change" : "Turn on"}
                      </Button>
                    </CollectTile>
                    <CollectTile
                      title="Import reviews"
                      description="Bring reviews over from Judge.me, Loox, Yotpo, Shopify Product Reviews or a CSV file."
                    >
                      <Button url="/app/import">Import</Button>
                      <Button variant="plain" url="/app/export">
                        Export
                      </Button>
                    </CollectTile>
                  </InlineGrid>
                </BlockStack>
              </Card>
            </div>
            <Form method="post">
              <BlockStack gap="500">
                <Card>
                  <BlockStack gap="400">
                    <Text as="h2" variant="headingLg">
                      Widget appearance
                    </Text>
                    <BlockStack gap="100">
                      <Text as="span">Accent color</Text>
                      <InlineStack gap="200" blockAlign="center">
                        <input
                          aria-label="Choose accent color"
                          type="color"
                          value={
                            /^#[0-9a-f]{6}$/i.test(accentColor)
                              ? accentColor
                              : "#D95D39"
                          }
                          onChange={(event) =>
                            setAccentColor(event.target.value)
                          }
                          style={{
                            width: 40,
                            height: 40,
                            padding: 0,
                            border: "1px solid #d9d0c5",
                            borderRadius: 6,
                            cursor: "pointer",
                          }}
                        />
                        <div style={{ flexGrow: 1 }}>
                          <TextField
                            label="Accent color"
                            labelHidden
                            name="accentColor"
                            value={accentColor}
                            onChange={setAccentColor}
                            autoComplete="off"
                            helpText="Used for stars, buttons, and the review form."
                          />
                        </div>
                      </InlineStack>
                    </BlockStack>
                    <Select
                      label="Star display style"
                      name="starStyle"
                      options={[
                        { label: "Solid stars", value: "solid" },
                        { label: "Outlined stars", value: "outline" },
                      ]}
                      value={starStyle}
                      onChange={setStarStyle}
                    />
                    <Select
                      label="Widget alignment"
                      name="alignment"
                      options={[
                        { label: "Center", value: "center" },
                        { label: "Left", value: "left" },
                      ]}
                      value={alignment}
                      onChange={setAlignment}
                      helpText="Where the widget sits on the product page."
                    />
                  </BlockStack>
                </Card>
                <Card>
                  <BlockStack gap="400">
                    <Text as="h2" variant="headingLg">
                      Automatic publishing
                    </Text>
                    <Text as="p" tone="subdued">
                      Eligible pending reviews publish once they're 14 days old,
                      in the daily check or when you open Dashboard or Reviews.
                      Publish genuine
                      feedback of every rating; use moderation for spam and
                      inappropriate content.
                    </Text>
                    <input
                      type="hidden"
                      name="autoPublishThreshold"
                      value={autoPublishThreshold}
                    />
                    <BlockStack gap="200">
                      <RadioButton
                        label="5 stars reviews"
                        checked={autoPublishThreshold === "5stars"}
                        id="autoPublishThreshold-5stars"
                        name="autoPublishThreshold-display"
                        onChange={() => setAutoPublishThreshold("5stars")}
                      />
                      <RadioButton
                        label="4 stars and up"
                        checked={autoPublishThreshold === "4plus"}
                        id="autoPublishThreshold-4plus"
                        name="autoPublishThreshold-display"
                        onChange={() => setAutoPublishThreshold("4plus")}
                      />
                      <RadioButton
                        label="All reviews"
                        checked={autoPublishThreshold === "all"}
                        id="autoPublishThreshold-all"
                        name="autoPublishThreshold-display"
                        onChange={() => setAutoPublishThreshold("all")}
                      />
                      <RadioButton
                        label="Disabled"
                        checked={autoPublishThreshold === "disabled"}
                        id="autoPublishThreshold-disabled"
                        name="autoPublishThreshold-display"
                        onChange={() => setAutoPublishThreshold("disabled")}
                      />
                    </BlockStack>
                  </BlockStack>
                </Card>
                <div id="review-collection" />
                <Card>
                  <BlockStack gap="400">
                    <Text as="h2" variant="headingLg">
                      Review collection
                    </Text>
                    <input
                      type="hidden"
                      name="reviewFormOn"
                      value={reviewFormOn ? "true" : "false"}
                    />
                    <Checkbox
                      label="Allow customers to submit reviews"
                      checked={reviewFormOn}
                      onChange={setReviewFormOn}
                    />
                  </BlockStack>
                </Card>
                <Card>
                  <InlineStack align="space-between" blockAlign="center">
                    <BlockStack gap="100">
                      <Text as="h2" variant="headingLg">
                        Recycle bin
                      </Text>
                      <Text as="p" tone="subdued">
                        Deleted reviews always move to trash for 30 days.
                        Permanent deletion is available in Trash.
                      </Text>
                    </BlockStack>
                  </InlineStack>
                </Card>
                <div id="review-discount" />
                <Card>
                  <BlockStack gap="400">
                    <Text as="h2" variant="headingLg">
                      Discount for reviewers
                    </Text>
                    <Text as="p" tone="subdued">
                      Reward customers with a one-time discount code after they
                      submit a review. Each shopper can earn one code a day, and
                      your store gives out up to 20 codes a day.
                    </Text>
                    <input
                      type="hidden"
                      name="reviewDiscountPercent"
                      value={reviewDiscountPercent}
                    />
                    <BlockStack gap="200">
                      <RadioButton
                        label="10% discount"
                        checked={reviewDiscountPercent === "10"}
                        id="reviewDiscountPercent-10"
                        name="reviewDiscountPercent-display"
                        onChange={() => setReviewDiscountPercent("10")}
                      />
                      <RadioButton
                        label="20% discount"
                        checked={reviewDiscountPercent === "20"}
                        id="reviewDiscountPercent-20"
                        name="reviewDiscountPercent-display"
                        onChange={() => setReviewDiscountPercent("20")}
                      />
                      <RadioButton
                        label="No discount"
                        checked={reviewDiscountPercent === "none"}
                        id="reviewDiscountPercent-none"
                        name="reviewDiscountPercent-display"
                        onChange={() => setReviewDiscountPercent("none")}
                      />
                    </BlockStack>
                  </BlockStack>
                </Card>
                <Button
                  submit
                  variant="primary"
                  loading={navigation.state === "submitting"}
                >
                  Save settings
                </Button>
                {actionData?.error ? (
                  <div role="alert">
                    <Text as="p" tone="critical">
                      {actionData.error}
                    </Text>
                  </div>
                ) : null}
                {actionData?.saved ? (
                  <Text tone="success">Settings saved.</Text>
                ) : null}
              </BlockStack>
            </Form>
          </BlockStack>
        </Layout.Section>
        <Layout.Section variant="oneThird">
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">
                TrustLoom widget
              </Text>
              <Text as="p" tone="subdued">
                Live style preview · sample content
              </Text>
              <div
                className="reviewloom-settings-preview"
                style={{
                  textAlign: alignment,
                  "--preview-accent": accentColor,
                }}
              >
                <div className="reviewloom-sp-summary">
                  <span className="reviewloom-sp-score">4.8</span>
                  <div>
                    <span
                      className="reviewloom-preview-stars"
                      style={{ color: accentColor }}
                    >
                      {starStyle === "outline" ? "★★★★☆" : "★★★★★"}
                    </span>
                    <Text as="p" tone="subdued">
                      Based on 23 reviews
                    </Text>
                  </div>
                </div>
                <div className="reviewloom-sp-card">
                  <span className="reviewloom-avatar" aria-hidden="true">
                    A
                  </span>
                  <div>
                    <Text as="p" fontWeight="semibold">
                      Alex Morgan
                    </Text>
                    <span
                      className="reviewloom-preview-stars"
                      style={{ color: accentColor, fontSize: 12 }}
                    >
                      {starStyle === "outline" ? "★★★★☆" : "★★★★★"}
                    </span>
                    <Text as="p">
                      Comfortable fabric and a great fit. Arrived earlier than
                      expected.
                    </Text>
                  </div>
                </div>
                {reviewFormOn ? (
                  <button type="button" disabled>
                    Write a review
                  </button>
                ) : (
                  <Text as="p" tone="subdued">
                    Review form paused
                  </Text>
                )}
              </div>
              <Text as="p" tone="subdued">
                Add the TrustLoom app block to your product template in the
                theme editor.
              </Text>
            </BlockStack>
          </Card>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
