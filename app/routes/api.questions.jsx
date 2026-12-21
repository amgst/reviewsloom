import { json } from "@remix-run/node";
import prisma from "../db.server";
import {
  storefrontContext,
  limitStorefront,
  textField,
  boundedFormData,
  limitShopAction,
} from "../security.server";

const PRODUCT_ID = /^\d{1,30}$/;

const fail = (error) => {
  if (error instanceof Response) return error;
  console.error("[api.questions] request failed", {
    name: error.name,
    code: error.code,
  });
  return json(
    { error: "Questions are temporarily unavailable. Please try again." },
    { status: 500 },
  );
};

export const loader = async ({ request }) => {
  try {
    return await questionsLoader(request);
  } catch (error) {
    return fail(error);
  }
};

export const action = async ({ request }) => {
  try {
    return await questionsAction(request);
  } catch (error) {
    return fail(error);
  }
};

async function questionsLoader(request) {
  const { shop } = await storefrontContext(request);
  const url = new URL(request.url);
  const productId = url.searchParams.get("product_id");
  if (!productId || !PRODUCT_ID.test(productId))
    return json({ error: "A product is required." }, { status: 400 });
  const limit = Math.min(
    50,
    Math.max(1, Math.floor(Number(url.searchParams.get("limit")) || 20)),
  );
  const questions = await prisma.question.findMany({
    where: { shop, productId, status: "PUBLISHED" },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      question: true,
      answer: true,
      asker: true,
      createdAt: true,
      answeredAt: true,
    },
  });
  return json(
    { count: questions.length, questions },
    { headers: { "Cache-Control": "private, max-age=60" } },
  );
}

async function questionsAction(request) {
  const { shop } = await storefrontContext(request);
  const data = await boundedFormData(request, 24_000);
  await limitStorefront(request, shop, "question", 10, data);
  await limitShopAction(
    shop,
    "questions",
    100,
    "This store's daily question limit has been reached. Please try again tomorrow.",
  );
  const productId = new URL(request.url).searchParams.get("product_id");
  if (!productId || !PRODUCT_ID.test(productId))
    return json({ error: "A product is required." }, { status: 400 });
  const question = await prisma.question.create({
    data: {
      shop,
      productId,
      productName: textField(data, "product_name", 300) || "Product question",
      question: textField(data, "question", 3000, true),
      asker: textField(data, "asker", 100, true),
      status: "PENDING",
    },
  });
  return json(
    { question: { id: question.id, status: question.status } },
    { status: 201 },
  );
}
