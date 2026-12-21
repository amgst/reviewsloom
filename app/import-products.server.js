// Matches imported reviews to products in this shop, by product ID or handle,
// and fills in product names from Shopify where the CSV has none.

const BY_ID = `#graphql
  query ImportProductsById($ids: [ID!]!) {
    nodes(ids: $ids) { ... on Product { id title handle } }
  }`;
const BY_HANDLE = `#graphql
  query ImportProductsByHandle($query: String!) {
    products(first: 50, query: $query) { nodes { id title handle } }
  }`;

const numericId = (gid) => String(gid).split("/").pop();

async function run(admin, query, variables) {
  const response = await admin.graphql(query, { variables });
  const { data, errors } = await response.json();
  if (errors?.length) throw new Error("Shopify product lookup failed.");
  return data;
}

export async function resolveImportProducts(admin, rows) {
  const byId = new Map();
  const byHandle = new Map();
  const ids = [...new Set(rows.map((r) => r.productId).filter(Boolean))];
  const handles = [
    ...new Set(rows.filter((r) => !r.productId).map((r) => r.productHandle)),
  ];
  for (let i = 0; i < ids.length; i += 100) {
    const data = await run(admin, BY_ID, {
      ids: ids.slice(i, i + 100).map((id) => `gid://shopify/Product/${id}`),
    });
    for (const node of data?.nodes || [])
      if (node?.id) byId.set(numericId(node.id), node);
  }
  for (let i = 0; i < handles.length; i += 25) {
    const query = handles
      .slice(i, i + 25)
      .map((handle) => `handle:${handle}`)
      .join(" OR ");
    const data = await run(admin, BY_HANDLE, { query });
    for (const node of data?.products?.nodes || [])
      byHandle.set(node.handle.toLowerCase(), node);
  }
  const resolved = [];
  const errors = [];
  rows.forEach((row) => {
    const product = row.productId
      ? byId.get(row.productId)
      : byHandle.get(row.productHandle);
    if (!product) {
      errors.push(
        `${row.reviewer}'s review: no product in your store matches ${row.productId ? `ID ${row.productId}` : `handle "${row.productHandle}"`}.`,
      );
      return;
    }
    // eslint-disable-next-line no-unused-vars
    const { productHandle, ...rest } = row;
    resolved.push({
      ...rest,
      productId: numericId(product.id),
      productName: (row.productName || product.title).slice(0, 300),
    });
  });
  return { rows: resolved, errors };
}
