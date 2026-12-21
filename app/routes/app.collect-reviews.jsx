import { authenticate } from "../shopify.server";

// Collect reviews now lives in Settings. Keep this route so old links still work.
export const loader = async ({ request }) => {
  const { redirect } = await authenticate.admin(request);
  return redirect("/app/settings#collect-reviews");
};
