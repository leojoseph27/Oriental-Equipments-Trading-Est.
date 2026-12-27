// POST /api/send-enquiry — the single server endpoint every enquiry form on
// the site posts to. Runs on Vercel (prerender: false); everything else on the
// site stays fully static. Validation, rate limiting, spam checks and the
// actual Resend send all live in src/lib/email.ts so no API key or internal
// detail ever reaches the client — responses are deliberately generic.
import type { APIRoute } from "astro";
import { validateEnquiry, rateLimited, sendEnquiryEmail, type EnquiryPayload } from "../../lib/email";

export const prerender = false;

const ALLOWED_KEYS = new Set([
  "kind", "name", "email", "phone", "company", "category", "product",
  "productCode", "catalogueRef", "quantity", "message", "page", "website",
]);
const MAX_LEN: Record<string, number> = {
  name: 120, email: 200, phone: 40, company: 120, category: 80, product: 200,
  productCode: 80, catalogueRef: 120, quantity: 120, message: 3000, page: 300, website: 120,
};

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export const POST: APIRoute = async ({ request, clientAddress }) => {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    (typeof clientAddress === "string" ? clientAddress : "unknown");

  if (rateLimited(ip)) {
    return new Response(JSON.stringify({ ok: false, error: "Too many enquiries submitted recently. Please try again later." }), { status: 429, headers: { "content-type": "application/json" } });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "Invalid request." }), { status: 400, headers: { "content-type": "application/json" } });
  }

  // whitelist + length-cap every field before it goes anywhere
  const payload: EnquiryPayload = { kind: "" as EnquiryPayload["kind"] };
  for (const [k, v] of Object.entries(body)) {
    if (!ALLOWED_KEYS.has(k)) continue;
    const s = str(v).slice(0, MAX_LEN[k] ?? 200);
    (payload as Record<string, unknown>)[k] = s;
  }
  payload.kind = str(body.kind) as EnquiryPayload["kind"];

  const invalid = validateEnquiry(payload);
  if (invalid) {
    return new Response(JSON.stringify({ ok: false, error: invalid }), { status: 400, headers: { "content-type": "application/json" } });
  }

  const result = await sendEnquiryEmail(payload);
  if (!result.ok) {
    return new Response(JSON.stringify({ ok: false, error: result.error }), { status: 502, headers: { "content-type": "application/json" } });
  }
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
};
