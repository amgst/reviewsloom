import {
  BlockStack,
  Button,
  Card,
  InlineStack,
  Page,
  Text,
} from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";
import { useLoaderData } from "@remix-run/react";
import { authenticate } from "../shopify.server";
import { ThemeSetupGuide } from "../components/ThemeSetupGuide";
import { SUPPORT_EMAIL, hasSupportEmail } from "../support";

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  return { shop: session.shop, apiKey: process.env.SHOPIFY_API_KEY || "" };
};

export default function Help() {
  const { shop, apiKey } = useLoaderData();
  return (
    <Page
      title="Help & getting started"
      subtitle="Get your reviews live and keep collection running smoothly."
    >
      <TitleBar title="Help" />
      <BlockStack gap="500">
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingLg">
              Install your storefront widget
            </Text>
            <ThemeSetupGuide shop={shop} apiKey={apiKey} detailed />
            <Text as="p" tone="subdued">
              Use one main reviews widget per product page. Your setup checklist
              detects a widget connection; you still need to check its placement
              in the theme.
            </Text>
            <InlineStack gap="200">
              <Button url="/app">Open dashboard</Button>
            </InlineStack>
          </BlockStack>
        </Card>
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingLg">
              Why isn't a review visible?
            </Text>
            <Text as="p">
              Check its status in Reviews. Pending and rejected reviews stay
              hidden until published. Confirm the widget is on the correct
              product template and the review belongs to that product.
            </Text>
            <Text as="p">
              Deleted reviews stay in Trash for 30 days. Restore them there if
              you removed one by mistake.
            </Text>
            <Button url="/app/reviews">Manage reviews</Button>
          </BlockStack>
        </Card>
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingLg">
              Import authentic feedback
            </Text>
            <Text as="p">
              Upload a CSV of up to 500 reviews from the TrustLoom template,
              Judge.me, Loox, Yotpo or Shopify Product Reviews. Products are
              matched by ID or handle, and you see a preview before anything is
              saved. Imported reviews enter Pending, and repeat imports are
              skipped. Email columns are skipped and never saved.
            </Text>
            <Button url="/app/import">Import / export</Button>
          </BlockStack>
        </Card>
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingLg">
              Answer product questions
            </Text>
            <Text as="p">
              Questions from the Q&amp;A block arrive as Pending and stay
              hidden. Answering a question publishes it with your answer on the
              product page. Reject spam or questions you don't want to show.
            </Text>
            <Button url="/app/questions">Open Q&amp;A</Button>
          </BlockStack>
        </Card>
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingLg">
              Photo reviews
            </Text>
            <Text as="p">
              Customers can add up to three JPEG, PNG or WebP photos, up to 1 MB
              each. Photos are stored in your store's Shopify Files. They show
              on your store once the review is published, but files in Shopify
              Files have public links, even while a review is pending.
            </Text>
          </BlockStack>
        </Card>
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingLg">
              Rewards and automatic publishing
            </Text>
            <Text as="p">
              Turn on a 10% or 20% discount for reviewers in Settings. Each
              shopper can earn one code a day, and your store gives out up to 20
              codes a day. Reviews shorter than 10 characters, or that repeat
              another review's text, are saved but don't earn a code.
            </Text>
            <Text as="p">
              Automatic publishing makes eligible pending reviews live after 14
              days, based on the star ratings you choose.
            </Text>
            <Button url="/app/settings">Open settings</Button>
          </BlockStack>
        </Card>
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingLg">
              Keep feedback trustworthy
            </Text>
            <Text as="p">
              Publish genuine reviews across all ratings. Use rejection for
              spam, abusive content, or feedback unrelated to the product. If
              you offer an incentive, explain it clearly and offer it regardless
              of rating.
            </Text>
          </BlockStack>
        </Card>
        {hasSupportEmail() ? (
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingLg">
                Need help?
              </Text>
              <Text as="p">
                Email us at{" "}
                <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> and
                we'll get back to you.
              </Text>
            </BlockStack>
          </Card>
        ) : null}
      </BlockStack>
    </Page>
  );
}
