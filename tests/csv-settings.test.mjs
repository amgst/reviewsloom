import test from "node:test";
import assert from "node:assert/strict";
import { parseCsv, toCsvValue } from "../app/csv.js";
import { settingsInput } from "../app/settings-validation.js";
import { resolveImportProducts } from "../app/import-products.server.js";

const header = "product_id,product_name,reviewer,rating,body";
test("CSV handles quoted commas, escaped quotes, and embedded newlines", () => {
  const parsed = parseCsv(
    `${header}\r\n1,"Soft, warm shirt",Alex,4,"Great ""quality""\nand fit"`,
  );
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.rows[0].body, 'Great "quality"\nand fit');
  assert.equal(parsed.rows[0].status, "PENDING");
  assert.equal(parsed.rows[0].source, "import");
});
test("CSV rejects broken quotes, fractional ratings, and unsafe photo URLs", () => {
  assert.ok(parseCsv(`${header}\n1,Shirt,Alex,4,"broken`).errors.length);
  assert.ok(parseCsv(`${header}\n1,Shirt,Alex,3.5,Fine`).errors.length);
  assert.ok(
    parseCsv(`${header},image_url\n1,Shirt,Alex,5,Great,javascript:alert(1)`)
      .errors.length,
  );
});
test("exports escape spreadsheet formulas and round-trip customer text", () => {
  const body = '=HYPERLINK("https://example.com")';
  assert.ok(toCsvValue(body).startsWith("\"'"));
  assert.equal(
    parseCsv(`${header}\n1,Shirt,Alex,5,${toCsvValue(body)}`).rows[0].body,
    body,
  );
});
test("settings normalize removed eligibility and ignore retired email controls", () => {
  const data = new FormData();
  data.set("automaticRequestsOn", "true");
  data.set("requestEmailOn", "true");
  assert.equal("automaticRequestsOn" in settingsInput(data), false);
  assert.equal("requestEmailOn" in settingsInput(data), false);
  data.set("customerEligibility", "verifiedBuyer");
  assert.equal(settingsInput(data).customerEligibility, "everyone");
  data.set("customerEligibility", "loggedIn");
  assert.equal(settingsInput(data).customerEligibility, "everyone");
  data.set("customerEligibility", "everyone");
  data.set("accentColor", "red; background:url(x)");
  assert.throws(() => settingsInput(data));
});
test("CSV skips customer email columns and never keeps them", () => {
  const result = parseCsv(
    `${header},email\n1,Shirt,Alex,5,Great,customer@example.com`,
  );
  assert.equal(result.rows.length, 1);
  assert.equal(JSON.stringify(result.rows[0]).includes("customer@"), false);
  assert.ok(result.notices.some((n) => /Email/.test(n)));
});
test("CSV reads Judge.me style exports with handles, titles, dates and photos", () => {
  const csv = [
    "title,body,rating,review_date,source,curated,reviewer_name,reviewer_email,product_id,product_handle,reply,reply_date,picture_urls,ip_address,location",
    'Love it,"Soft and warm",5,2025-03-04 10:00:00 UTC,web,ok,Sara,sara@example.com,,linen-shirt,,,"https://cdn.example.com/a.jpg,https://cdn.example.com/b.jpg",1.2.3.4,PK',
  ].join("\n");
  const result = parseCsv(csv);
  assert.deepEqual(result.errors, []);
  const [row] = result.rows;
  assert.equal(row.productHandle, "linen-shirt");
  assert.equal(row.productId, "");
  assert.equal(row.reviewer, "Sara");
  assert.equal(row.body, "Love it\n\nSoft and warm");
  assert.equal(row.createdAt, "2025-03-04T10:00:00.000Z");
  assert.equal(row.imageUrl, "https://cdn.example.com/a.jpg");
  assert.equal(JSON.stringify(row).includes("1.2.3.4"), false);
});
test("CSV reads semicolon files, Yotpo headers and product GIDs", () => {
  const csv = [
    "Review Title;Review Content;Review Score;Product ID;Display Name;Email",
    "Nice;Fits well;4;gid://shopify/Product/123;Omar;o@example.com",
  ].join("\n");
  const result = parseCsv(csv);
  assert.deepEqual(result.errors, []);
  assert.equal(result.rows[0].productId, "123");
  assert.equal(result.rows[0].rating, 4);
});
test("CSV reports rows it can't use and keeps the rest", () => {
  const result = parseCsv(`${header}\n1,Shirt,Alex,5,Great\n2,Hat,,4,Nice`);
  assert.equal(result.rows.length, 1);
  assert.equal(result.errors.length, 1);
  assert.ok(parseCsv("reviewer,rating,body\nAlex,5,Great").errors.length);
});
test("import matches products by ID or handle and drops unknown ones", async () => {
  const admin = {
    graphql: async (query, { variables }) =>
      Response.json(
        query.includes("ImportProductsById")
          ? {
              data: {
                nodes: variables.ids.map((id) =>
                  id.endsWith("/1")
                    ? { id, title: "Shirt", handle: "shirt" }
                    : null,
                ),
              },
            }
          : {
              data: {
                products: {
                  nodes: [
                    {
                      id: "gid://shopify/Product/2",
                      title: "Hat",
                      handle: "hat",
                    },
                  ],
                },
              },
            },
      ),
  };
  const base = { reviewer: "A", rating: 5, body: "Good", productName: "" };
  const { rows, errors } = await resolveImportProducts(admin, [
    { ...base, productId: "1", productHandle: "" },
    { ...base, productId: "", productHandle: "hat" },
    { ...base, productId: "9", productHandle: "" },
  ]);
  assert.deepEqual(
    rows.map((r) => [r.productId, r.productName, "productHandle" in r]),
    [
      ["1", "Shirt", false],
      ["2", "Hat", false],
    ],
  );
  assert.equal(errors.length, 1);
});
