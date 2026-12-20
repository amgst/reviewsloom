import { json } from "@remix-run/node";
import { useEffect, useRef, useState } from "react";
import { useFetcher, useLoaderData, useSearchParams } from "@remix-run/react";
import {
  Badge,
  BlockStack,
  Button,
  Card,
  Divider,
  InlineStack,
  Page,
  Pagination,
  Text,
  TextField,
} from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { boundedFormData } from "../security.server";

const PAGE_SIZE = 25;
const PENDING_LIMIT = 50;

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const page = Math.min(
    10000,
    Math.max(
      1,
      Math.floor(Number(new URL(request.url).searchParams.get("page")) || 1),
    ),
  );
  // Unanswered questions always come first, oldest first, so none drop off
  // the page as new ones arrive. Answered and rejected ones are paged.
  const [pending, pendingCount, handled, handledCount] = await Promise.all([
    prisma.question.findMany({
      where: { shop, status: "PENDING" },
      orderBy: { createdAt: "asc" },
      take: PENDING_LIMIT,
    }),
    prisma.question.count({ where: { shop, status: "PENDING" } }),
    prisma.question.findMany({
      where: { shop, status: { not: "PENDING" } },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.question.count({ where: { shop, status: { not: "PENDING" } } }),
  ]);
  return json({
    questions: [...pending, ...handled],
    pendingCount,
    page,
    hasNext: page * PAGE_SIZE < handledCount,
  });
};

export const action = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const formData = await boundedFormData(request);
  const intent = formData.get("intent");
  const id = formData.get("id");
  if (typeof id !== "string" || !id.trim() || id.length > 100)
    return json({ error: "Choose a valid question." }, { status: 400 });
  if (!["answer", "reject"].includes(intent))
    return json({ error: "Invalid question action." }, { status: 400 });
  const question = await prisma.question.findFirst({
    where: { id, shop: session.shop },
  });
  if (!question) return json({ error: "Question not found." }, { status: 404 });
  if (intent === "answer") {
    const answer = String(formData.get("answer") || "").trim();
    if (!answer || answer.length > 5000)
      return json(
        { error: "Enter an answer of 1–5000 characters." },
        { status: 400 },
      );
    await prisma.question.updateMany({
      where: { id, shop: session.shop },
      data: { answer, status: "PUBLISHED", answeredAt: new Date() },
    });
  }
  if (intent === "reject") {
    await prisma.question.updateMany({
      where: { id, shop: session.shop },
      data: { status: "REJECTED" },
    });
  }
  return json({ ok: true });
};

function statusTone(status) {
  if (status === "PUBLISHED") return "success";
  if (status === "REJECTED") return "critical";
  return "attention";
}

function statusLabel(status) {
  if (status === "PUBLISHED") return "Published";
  if (status === "REJECTED") return "Rejected";
  return "Needs an answer";
}

function QuestionRow({ question }) {
  const answerFetcher = useFetcher();
  const rejectFetcher = useFetcher();
  const [answer, setAnswer] = useState(question.answer || "");
  const formRef = useRef(null);

  // Grammarly and similar extensions inject themselves into controlled
  // textareas and fight React's value updates, scrambling typed characters.
  useEffect(() => {
    const textarea = formRef.current?.querySelector("textarea[name='answer']");
    if (!textarea) return;
    textarea.setAttribute("data-gramm", "false");
    textarea.setAttribute("data-gramm_editor", "false");
    textarea.setAttribute("data-enable-grammarly", "false");
  }, []);

  return (
    <div className="reviewloom-section-heading" style={{ display: "block" }}>
      <BlockStack gap="200">
        <InlineStack
          align="space-between"
          blockAlign="start"
          gap="400"
          wrap={false}
        >
          <div className="reviewloom-cell-review" style={{ maxWidth: "none" }}>
            <span className="reviewloom-avatar" aria-hidden="true">
              {(question.asker || "?").trim().charAt(0) || "?"}
            </span>
            <BlockStack gap="100">
              <Text as="h3" variant="headingSm">
                {question.question}
              </Text>
              <Text as="p" variant="bodySm" tone="subdued">
                {question.asker} · {question.productName} ·{" "}
                {new Date(question.createdAt).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                  timeZone: "UTC",
                })}
              </Text>
            </BlockStack>
          </div>
          <Badge tone={statusTone(question.status)}>
            {statusLabel(question.status)}
          </Badge>
        </InlineStack>
        {question.status !== "REJECTED" ? (
          <answerFetcher.Form method="post" ref={formRef}>
            <input type="hidden" name="intent" value="answer" />
            <input type="hidden" name="id" value={question.id} />
            <BlockStack gap="200">
              <TextField
                label="Your answer"
                labelHidden
                name="answer"
                value={answer}
                onChange={setAnswer}
                multiline={2}
                autoComplete="off"
                placeholder="Type an answer to publish it on the product page"
              />
              <InlineStack gap="200">
                <Button
                  submit
                  variant="primary"
                  disabled={!answer.trim() || answerFetcher.state !== "idle"}
                  loading={answerFetcher.state !== "idle"}
                >
                  {question.status === "PUBLISHED"
                    ? "Update answer"
                    : "Publish answer"}
                </Button>
                {question.status === "PENDING" ? (
                  <Button
                    onClick={() =>
                      rejectFetcher.submit(
                        { intent: "reject", id: question.id },
                        { method: "post" },
                      )
                    }
                  >
                    Reject
                  </Button>
                ) : null}
              </InlineStack>
              <div role="status">
                {answerFetcher.data?.error ||
                  rejectFetcher.data?.error ||
                  (answerFetcher.data?.ok ? "Answer saved." : "")}
              </div>
            </BlockStack>
          </answerFetcher.Form>
        ) : null}
      </BlockStack>
    </div>
  );
}

export default function Questions() {
  const { questions, pendingCount, page, hasNext } = useLoaderData();
  const [params, setParams] = useSearchParams();
  const goTo = (target) => {
    const next = new URLSearchParams(params);
    target > 1 ? next.set("page", String(target)) : next.delete("page");
    setParams(next);
  };

  return (
    <Page>
      <TitleBar title="Questions & Answers" />
      <Card padding="0">
        <div className="reviewloom-section-heading">
          <div>
            <Text as="h2" variant="headingLg">
              Customer questions
            </Text>
            <Text as="p" tone="subdued">
              Answer a question to publish it on the product page. Rejecting
              hides it from the storefront.
            </Text>
          </div>
          <Badge tone={pendingCount ? "attention" : "success"}>
            {pendingCount ? `${pendingCount} to answer` : "All caught up"}
          </Badge>
        </div>
        <Divider />
        {questions.length ? (
          questions.map((question, index) => (
            <div key={question.id}>
              {index > 0 ? <Divider /> : null}
              <QuestionRow question={question} />
            </div>
          ))
        ) : (
          <div className="reviewloom-section-heading">
            <Text as="p" tone="subdued">
              No questions yet. They'll show up here as customers ask them on
              your product pages.
            </Text>
          </div>
        )}
        {pendingCount > PENDING_LIMIT ? (
          <div className="reviewloom-section-heading">
            <Text as="p" tone="subdued">
              {`Showing the ${PENDING_LIMIT} oldest unanswered questions. Answer or reject some to see the rest.`}
            </Text>
          </div>
        ) : null}
        {page > 1 || hasNext ? (
          <div className="reviewloom-section-heading">
            <Pagination
              hasPrevious={page > 1}
              hasNext={hasNext}
              onPrevious={() => goTo(page - 1)}
              onNext={() => goTo(page + 1)}
            />
          </div>
        ) : null}
      </Card>
    </Page>
  );
}
