// CSV import for reviews. Reads GrowthLoom's own template and the review
// exports of other apps and marketplaces (Judge.me, Loox, Yotpo, Shopify
// Product Reviews and similar), by matching their column names to ours.
// Email and other personal columns are skipped and never stored.

export const TEMPLATE_HEADER = [
  "product_id",
  "product_handle",
  "product_name",
  "reviewer",
  "rating",
  "title",
  "body",
  "review_date",
  "image_url",
];

// Our field -> header names other platforms use, after normalizing
// (lowercase, spaces and dashes turned into underscores).
const ALIASES = {
  product_id: [
    "product_id",
    "productid",
    "shopify_product_id",
    "product_external_id",
    "external_product_id",
  ],
  product_handle: ["product_handle", "handle"],
  product_url: ["product_url", "product_link", "url"],
  product_name: ["product_name", "product_title", "product", "item_name"],
  reviewer: [
    "reviewer",
    "reviewer_name",
    "author",
    "name",
    "display_name",
    "nickname",
    "full_name",
    "customer_name",
    "buyer_name",
    "user_name",
    "username",
  ],
  rating: [
    "rating",
    "review_score",
    "score",
    "stars",
    "star_rating",
    "review_rating",
  ],
  title: ["title", "review_title", "headline", "subject"],
  body: [
    "body",
    "review",
    "review_content",
    "review_body",
    "review_text",
    "content",
    "comment",
    "comments",
    "text",
  ],
  review_date: [
    "review_date",
    "date",
    "created_at",
    "submitted_at",
    "review_time",
    "date_created",
    "published_at",
  ],
  image_url: [
    "image_url",
    "picture_urls",
    "photo_url",
    "photo_urls",
    "img",
    "image",
    "images",
    "photos",
    "review_images",
    "media",
  ],
};

// Personal data we never store. Matching columns are skipped.
const PRIVATE_COLUMN = /e_?mail|phone|ip_address|^ip$|address/;

const normalizeHeader = (name) =>
  name
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/[^a-z0-9_]/g, "");

function detectDelimiter(source) {
  const end = source.search(/\r?\n/);
  const firstLine = end === -1 ? source : source.slice(0, end);
  const counts = [",", ";", "\t"].map((d) => [d, firstLine.split(d).length]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 1 ? counts[0][0] : ",";
}

function readRecords(source, delimiter) {
  const records = [];
  let row = [],
    cell = "",
    quoted = false,
    closed = false;
  const push = () => {
    row.push(cell.trim());
    cell = "";
    closed = false;
  };
  const endRow = () => {
    push();
    if (row.some(Boolean)) records.push(row);
    row = [];
  };
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        closed = true;
      } else cell += char;
    } else if (char === '"' && !cell.trim() && !closed) quoted = true;
    else if (char === delimiter) push();
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i++;
      endRow();
    } else if ((closed && char.trim()) || char === '"')
      return { error: "CSV contains a misplaced quote." };
    else if (!closed) cell += char;
  }
  if (quoted) return { error: "CSV has an unclosed quoted field." };
  if (cell || row.length || closed) endRow();
  return { records };
}

// A Shopify product number, from a plain number or a product GID.
function cleanProductId(value) {
  const text = String(value || "").trim();
  const gid = text.match(/^gid:\/\/shopify\/Product\/(\d{1,30})$/);
  if (gid) return gid[1];
  return /^\d{1,30}$/.test(text) ? text : "";
}

function handleFromUrl(value) {
  const match = String(value || "").match(/\/products\/([a-z0-9][a-z0-9-]*)/i);
  return match ? match[1].toLowerCase() : "";
}

function firstHttpsUrl(value) {
  const candidates = String(value || "")
    .split(/[\s,|;]+/)
    .filter(Boolean);
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate);
      if (url.protocol === "https:" && !url.username && !url.password)
        return { url: url.toString() };
    } catch {
      // Try the next one.
    }
  }
  return candidates.length ? { invalid: true } : {};
}

function parseRating(value) {
  const text = String(value || "").trim();
  if (!/^\d+(\.0+)?(\s*(\/\s*5|stars?))?$/i.test(text)) return NaN;
  return Number(text.match(/^\d+/)[0]);
}

function parseDate(value) {
  if (!value) return undefined;
  const time = Date.parse(value.replace(/ UTC$/i, "Z"));
  if (Number.isNaN(time)) return undefined;
  if (time > Date.now() + 86400000 || time < Date.UTC(2000, 0, 1))
    return undefined;
  return new Date(time).toISOString();
}

export function parseCsv(text) {
  if (text.length > 2_000_000)
    return { rows: [], errors: ["CSV must be smaller than 2 MB."] };
  const source = text.replace(/^\uFEFF/, "");
  const { records, error } = readRecords(source, detectDelimiter(source));
  if (error) return { rows: [], errors: [error] };
  if (!records.length)
    return { rows: [], errors: ["Add a CSV with a header and review rows."] };
  if (records.length > 501)
    return { rows: [], errors: ["Import up to 500 reviews at a time."] };

  const header = records.shift().map(normalizeHeader);
  if (new Set(header.filter(Boolean)).size !== header.filter(Boolean).length)
    return { rows: [], errors: ["CSV headers must be unique."] };
  const columns = {};
  const unused = [];
  let privateSkipped = false;
  header.forEach((name, index) => {
    if (!name) return;
    if (PRIVATE_COLUMN.test(name)) {
      privateSkipped = true;
      return;
    }
    const field = Object.keys(ALIASES).find((key) =>
      ALIASES[key].includes(name),
    );
    if (field && !(field in columns)) columns[field] = index;
    else unused.push(name);
  });

  const missing = [];
  if (
    !["product_id", "product_handle", "product_url"].some((f) => f in columns)
  )
    missing.push("product_id or product_handle");
  ["reviewer", "rating", "body"].forEach((field) => {
    if (!(field in columns) && !(field === "body" && "title" in columns))
      missing.push(field);
  });
  if (missing.length)
    return {
      rows: [],
      errors: [
        `Missing columns: ${missing.join(", ")}. Download the template to see the column names GrowthLoom reads.`,
      ],
    };

  const notices = [];
  if (privateSkipped)
    notices.push(
      "Email, phone and address columns were skipped and won't be saved.",
    );
  if (unused.length)
    notices.push(`These columns were not used: ${unused.join(", ")}.`);

  const rows = [],
    errors = [];
  let unreadDates = 0;
  records.forEach((cells, index) => {
    const line = index + 2;
    const get = (field) =>
      field in columns
        ? (cells[columns[field]] || "").replace(/^'(?=[=+\-@])/, "").trim()
        : "";
    const rawId = get("product_id");
    const productId = cleanProductId(rawId);
    const productHandle = (
      get("product_handle") || handleFromUrl(get("product_url"))
    ).toLowerCase();
    if (rawId && !productId && !productHandle) {
      errors.push(`Row ${line}: product_id must be a Shopify product number.`);
      return;
    }
    if (!productId && !/^[a-z0-9][a-z0-9-]{0,254}$/.test(productHandle)) {
      errors.push(`Row ${line}: add a product ID or product handle.`);
      return;
    }
    const rating = parseRating(get("rating"));
    const title = get("title");
    const text = get("body");
    const body =
      title && text && !text.startsWith(title)
        ? `${title}\n\n${text}`
        : text || title;
    const reviewer = get("reviewer");
    const productName = get("product_name");
    const image = firstHttpsUrl(get("image_url"));
    if (image.invalid) {
      errors.push(`Row ${line}: photo URL must use HTTPS.`);
      return;
    }
    if (
      !reviewer ||
      !body ||
      !Number.isInteger(rating) ||
      rating < 1 ||
      rating > 5 ||
      body.length > 5000 ||
      reviewer.length > 100 ||
      productName.length > 300
    ) {
      errors.push(
        `Row ${line}: check the reviewer, review text, field lengths and rating (whole number 1–5).`,
      );
      return;
    }
    const createdAt = parseDate(get("review_date"));
    if (get("review_date") && !createdAt) unreadDates++;
    rows.push({
      productId,
      productHandle: productId ? "" : productHandle,
      productName,
      reviewer,
      rating,
      body,
      imageUrl: image.url || null,
      ...(createdAt ? { createdAt } : {}),
      status: "PENDING",
      source: "import",
    });
  });
  if (unreadDates)
    notices.push(
      `${unreadDates} review date(s) couldn't be read, so those reviews use today's date.`,
    );
  return { rows, errors, notices };
}

export function toCsvValue(value) {
  let text = value == null ? "" : String(value);
  // Spreadsheet programs can execute formulas in CSV cells.
  if (/^[\s]*[=+\-@]/.test(text) || /^[\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
