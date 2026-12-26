import { useRef, useState } from "react";
import { createHash } from "node:crypto";
import { parseCsv, TEMPLATE_HEADER } from "../csv";
import { json } from "@remix-run/node";
import {
  Form,
  useActionData,
  useSubmit,
  useNavigation,
} from "@remix-run/react";
import {
  Banner,
  BlockStack,
  Box,
  Button,
  Card,
  Checkbox,
  DataTable,
  Divider,
  DropZone,
  InlineStack,
  Layout,
  List,
  Page,
  Select,
  Text,
  TextField,
} from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { boundedFormData } from "../security.server";
import { resolveImportProducts } from "../import-products.server";

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await boundedFormData(request, 2_500_000);
  const csv = String(formData.get("csv") || "");
  const parsed = parseCsv(csv);
  if (!parsed.rows.length)
    return json(
      {
        imported: 0,
        errors: parsed.errors.length
          ? parsed.errors
          : ["Include at least one review row."],
      },
      { status: 400 },
    );
  let resolved;
  try {
    resolved = await resolveImportProducts(admin, parsed.rows);
  } catch {
    return json(
      {
        errors: [
          "We couldn't check your products with Shopify. Please try again.",
        ],
      },
      { status: 503 },
    );
  }
  const rows = resolved.rows;
  const skipped = [...parsed.errors, ...resolved.errors];
  if (!rows.length)
    return json({ imported: 0, errors: skipped }, { status: 400 });
  const digest = createHash("sha256").update(csv).digest("hex");
  if (formData.get("intent") !== "import")
    return json({
      preview: rows.slice(0, 5),
      total: rows.length,
      skippedRows: skipped,
      notices: parsed.notices || [],
      digest,
    });
  if (formData.get("digest") !== digest)
    return json(
      { errors: ["Your CSV changed. Preview it again before importing."] },
      { status: 400 },
    );
  const publish = formData.get("publish") === "true";
  const result = await prisma.review.createMany({
    data: rows.map((row) => ({
      ...row,
      status: publish ? "APPROVED" : "PENDING",
      shop: session.shop,
      importKey: createHash("sha256")
        .update(
          JSON.stringify([
            session.shop,
            row.productId,
            row.reviewer,
            row.rating,
            row.body,
          ]),
        )
        .digest("hex"),
    })),
    skipDuplicates: true,
  });
  return json({
    imported: result.count,
    published: publish,
    duplicates: rows.length - result.count,
    skippedCount: skipped.length,
    errors: [],
  });
};

const SOURCES = [
  {
    value: "template",
    label: "GrowthLoom template",
    help: "Fill in our template: product ID or handle, reviewer, rating (1-5) and review text are required. Product name, title, review date and photo URL are optional.",
  },
  {
    value: "judgeme",
    label: "Judge.me",
    help: "Export your reviews from Judge.me as a CSV and upload the file as it is. GrowthLoom reads Judge.me's column names.",
  },
  {
    value: "loox",
    label: "Loox",
    help: "Export your reviews from Loox as a CSV and upload the file as it is. GrowthLoom reads Loox's column names.",
  },
  {
    value: "yotpo",
    label: "Yotpo",
    help: "Export your reviews from Yotpo as a CSV and upload the file as it is. GrowthLoom reads Yotpo's column names.",
  },
  {
    value: "shopify",
    label: "Shopify Product Reviews",
    help: "Upload the CSV exported from Shopify's Product Reviews app as it is. Products are matched by their handle.",
  },
  {
    value: "daraz",
    label: "Daraz",
    help: "Daraz has no review export. Copy reviews from your Daraz Seller Center into the template, one row per review, with the Shopify product they belong to. Only bring over reviews customers left on your own Daraz listing for the same product.",
  },
  {
    value: "other",
    label: "Other app or marketplace",
    help: "Most review CSVs work as they are. GrowthLoom matches common column names, and anything it can't use is listed before you import.",
  },
];

const TEMPLATE_CSV = `${TEMPLATE_HEADER.join(",")}
7920123456789,,Canvas weekend tote,Ayesha K.,5,Great bag,"Strong stitching and fast delivery.",2026-11-02,
,canvas-weekend-tote,,Bilal R.,4,,"Good size, the strap could be longer.",2026-11-20,https://cdn.shopify.com/example-photo.jpg
`;

function downloadTemplate() {
  const blob = new Blob([TEMPLATE_CSV], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "growthloom-import-template.csv";
  link.click();
  URL.revokeObjectURL(url);
}

export default function Import() {
  const actionData = useActionData();
  const submit = useSubmit();
  const navigation = useNavigation();
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileError, setFileError] = useState("");
  const [reading, setReading] = useState(false);
  const [previewText, setPreviewText] = useState(null);
  const fileRead = useRef(0);
  const busy = reading || navigation.state !== "idle";
  const changeCsv = (text) => {
    fileRead.current++;
    setReading(false);
    setCsv(text);
    setFileName("");
    setFileError("");
    setPreviewText(null);
  };
  const [sourceKey, setSourceKey] = useState("template");
  const [publishNow, setPublishNow] = useState(false);
  const source = SOURCES.find((item) => item.value === sourceKey);
  const chooseFile = async (file) => {
    if (!file) return;
    const currentRead = ++fileRead.current;
    setCsv("");
    setPreviewText(null);
    setFileName("");
    setFileError("");
    if (!/\.csv$/i.test(file.name) || file.size > 2_000_000) {
      setReading(false);
      setFileError("Choose a .csv file smaller than 2 MB.");
      return;
    }
    setReading(true);
    try {
      const text = await file.text();
      if (currentRead !== fileRead.current) return;
      const { rows, errors } = parseCsv(text);
      if (!rows.length) {
        setFileError(errors[0] || "Include at least one review row.");
        return;
      }
      setCsv(text);
      setFileName(file.name);
    } catch {
      if (currentRead === fileRead.current)
        setFileError("This file could not be read. Choose it again.");
    } finally {
      if (currentRead === fileRead.current) setReading(false);
    }
  };

  const preview = actionData?.preview && previewText === csv && !busy;
  return (
    <Page
      title="Import & export reviews"
      backAction={{ content: "Settings", url: "/app/settings#collect-reviews" }}
    >
      <TitleBar title="Import & export reviews" />
      <Layout>
        <Layout.Section>
          <BlockStack gap="500">
            <Card>
              <Form
                method="post"
                encType="multipart/form-data"
                onSubmit={() => setPreviewText(csv)}
              >
                <BlockStack gap="400">
                  <BlockStack gap="100">
                    <Text as="h2" variant="headingLg">
                      Import reviews
                    </Text>
                    <Text as="p" tone="subdued">
                      Bring over up to 500 genuine reviews at a time. They
                      arrive as Pending so you can check them first, unless you
                      choose to publish them right away. Reviews you already
                      imported are skipped.
                    </Text>
                  </BlockStack>
                  <Select
                    label="Where are your reviews from?"
                    options={SOURCES.map(({ value, label }) => ({
                      value,
                      label,
                    }))}
                    value={sourceKey}
                    onChange={setSourceKey}
                  />
                  <InlineStack gap="300" blockAlign="center" wrap={false}>
                    <div style={{ flex: 1 }}>
                      <Text as="p">{source.help}</Text>
                    </div>
                    {["template", "daraz", "other"].includes(sourceKey) ? (
                      <Button onClick={downloadTemplate}>
                        Download template
                      </Button>
                    ) : null}
                  </InlineStack>
                  <DropZone
                    label="CSV file"
                    accept=".csv,text/csv"
                    type="file"
                    allowMultiple={false}
                    disabled={navigation.state !== "idle"}
                    onDrop={(files) => chooseFile(files[0])}
                  >
                    {fileName ? (
                      <Box padding="400">
                        <Text as="p" alignment="center">
                          {fileName}
                        </Text>
                      </Box>
                    ) : (
                      <DropZone.FileUpload
                        actionTitle="Choose CSV file"
                        actionHint="or drop it here, up to 2 MB"
                      />
                    )}
                  </DropZone>
                  <div role="status" aria-live="polite">
                    {reading ? (
                      <Text as="p">Reading CSV…</Text>
                    ) : fileError ? (
                      <Text as="p" tone="critical">
                        {fileError}
                      </Text>
                    ) : null}
                  </div>
                  <details>
                    <summary>Or paste CSV data</summary>
                    <Box paddingBlockStart="200">
                      <TextField
                        label="CSV data"
                        labelHidden
                        value={csv}
                        onChange={changeCsv}
                        disabled={navigation.state !== "idle"}
                        multiline={6}
                        autoComplete="off"
                        placeholder={TEMPLATE_HEADER.join(",")}
                      />
                    </Box>
                  </details>
                  <input type="hidden" name="csv" value={csv} />
                  <InlineStack>
                    <Button submit disabled={!csv.trim() || busy}>
                      Preview import
                    </Button>
                  </InlineStack>
                  {preview ? (
                    <BlockStack gap="300">
                      <Divider />
                      <Text as="h3" variant="headingMd">
                        Ready to import {actionData.total} review
                        {actionData.total === 1 ? "" : "s"}
                      </Text>
                      {actionData.notices?.length ? (
                        <Banner tone="info">
                          <BlockStack gap="100">
                            {actionData.notices.map((notice) => (
                              <p key={notice}>{notice}</p>
                            ))}
                          </BlockStack>
                        </Banner>
                      ) : null}
                      {actionData.skippedRows?.length ? (
                        <Banner
                          tone="warning"
                          title={`${actionData.skippedRows.length} row${actionData.skippedRows.length === 1 ? "" : "s"} will be skipped`}
                        >
                          <List type="bullet">
                            {actionData.skippedRows
                              .slice(0, 10)
                              .map((error, index) => (
                                <List.Item key={index}>{error}</List.Item>
                              ))}
                          </List>
                          {actionData.skippedRows.length > 10 ? (
                            <p>
                              And {actionData.skippedRows.length - 10} more.
                            </p>
                          ) : null}
                        </Banner>
                      ) : null}
                      <DataTable
                        columnContentTypes={["text", "text", "numeric", "text"]}
                        headings={["Product", "Reviewer", "Rating", "Review"]}
                        rows={actionData.preview.map((row) => [
                          row.productName,
                          row.reviewer,
                          `${row.rating}/5`,
                          row.body.length > 80
                            ? `${row.body.slice(0, 80)}…`
                            : row.body,
                        ])}
                        footerContent={
                          actionData.total > actionData.preview.length
                            ? `Showing ${actionData.preview.length} of ${actionData.total}`
                            : undefined
                        }
                      />
                      <Checkbox
                        label="Publish imported reviews right away"
                        helpText="Leave this off to check each review in Reviews before it goes live."
                        checked={publishNow}
                        onChange={setPublishNow}
                      />
                      <InlineStack>
                        <Button
                          disabled={navigation.state !== "idle"}
                          onClick={() =>
                            submit(
                              {
                                csv,
                                digest: actionData.digest,
                                intent: "import",
                                publish: publishNow ? "true" : "false",
                              },
                              {
                                method: "post",
                                encType: "multipart/form-data",
                              },
                            )
                          }
                          variant="primary"
                        >
                          {`Import ${actionData.total} genuine review${actionData.total === 1 ? "" : "s"}`}
                        </Button>
                      </InlineStack>
                    </BlockStack>
                  ) : null}
                  {actionData?.imported !== undefined &&
                  !actionData.errors?.length ? (
                    <Banner tone="success">
                      <p>
                        Imported {actionData.imported} review
                        {actionData.imported === 1 ? "" : "s"}.
                        {actionData.published
                          ? " They're published on your store."
                          : " They're waiting in Reviews as Pending."}
                        {actionData.duplicates
                          ? ` ${actionData.duplicates} already imported earlier were skipped.`
                          : ""}
                        {actionData.skippedCount
                          ? ` ${actionData.skippedCount} row(s) with problems were skipped.`
                          : ""}
                      </p>
                    </Banner>
                  ) : null}
                  {actionData?.errors?.length ? (
                    <Banner
                      tone="critical"
                      title="We couldn't import this file"
                    >
                      <List type="bullet">
                        {actionData.errors.slice(0, 10).map((error, index) => (
                          <List.Item key={index}>{error}</List.Item>
                        ))}
                      </List>
                    </Banner>
                  ) : null}
                </BlockStack>
              </Form>
            </Card>
            <Card>
              <InlineStack align="space-between" blockAlign="center" gap="400">
                <BlockStack gap="100">
                  <Text as="h2" variant="headingMd">
                    Export reviews
                  </Text>
                  <Text as="p" tone="subdued">
                    Download all your reviews as a CSV to back them up, or edit
                    and import them again.
                  </Text>
                </BlockStack>
                <Button url="/app/export">Export reviews</Button>
              </InlineStack>
            </Card>
          </BlockStack>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
