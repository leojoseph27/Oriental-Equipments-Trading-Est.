// email.ts — server-side email service. Every enquiry on the site funnels
// through sendEnquiryEmail() so there is exactly one Resend integration, one
// template renderer and one place that touches the API key. Never import this
// from client scripts — it is only used by /api/send-enquiry.
import { Resend } from "resend";

export type EnquiryKind = "quote" | "quote-modal" | "callback" | "email-enquiry";

export interface EnquiryPayload {
  kind: EnquiryKind;
  name?: string;
  email?: string;
  phone?: string;
  company?: string;
  category?: string;
  product?: string;
  productCode?: string;
  catalogueRef?: string;
  quantity?: string;
  message?: string;
  page?: string;
  // honeypot — bots fill it, humans never see it
  website?: string;
}

const KIND_LABELS: Record<EnquiryKind, string> = {
  quote: "Quote request (contact form)",
  "quote-modal": "Product quote request",
  callback: "Call back request",
  "email-enquiry": "Email enquiry",
};

// ---- validation (server-side mirror of the client rules) ----
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^[+\d ()\-.]{6,30}$/;

export function validateEnquiry(p: EnquiryPayload): string | null {
  if (!p || typeof p !== "object") return "Invalid request.";
  if (!p.kind || !(p.kind in KIND_LABELS)) return "Unknown enquiry type.";
  const name = (p.name ?? "").trim();
  const email = (p.email ?? "").trim();
  if (!name || name.length > 120) return "Enter your full name.";
  if (!email || email.length > 200 || !EMAIL_RE.test(email)) return "Enter a valid email address.";
  if (p.phone !== undefined && p.phone.trim() && !PHONE_RE.test(p.phone.trim()))
    return "Enter a valid phone number.";
  const message = (p.message ?? "").trim();
  if (message.length > 3000) return "Message is too long.";
  if (p.website && p.website.trim()) return "Spam detected."; // honeypot
  return null;
}

// ---- spam protection: in-memory per-instance rate limit ----
// On serverless this map is per warm instance (Vercel keeps a handful), so it
// is a first line of defence rather than a global guarantee. The honeypot,
// payload limits and Resend-side controls cover the rest.
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 8; // submissions per IP per window
const hits = new Map<string, number[]>();

export function rateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX) return true;
  recent.push(now);
  hits.set(ip, recent);
  // opportunistic cleanup so the map cannot grow unbounded
  if (hits.size > 500) for (const [k, v] of hits) if (v.every((t) => now - t >= RATE_WINDOW_MS)) hits.delete(k);
  return false;
}

// ---- HTML escaping: every user-supplied value passes through this before it
// touches the template, so no submitted text can inject markup or headers ----
function esc(v: string): string {
  return v
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function row(label: string, value?: string): string {
  const v = (value ?? "").trim();
  if (!v) return "";
  return `<tr><th scope="row">${esc(label)}</th><td>${esc(v)}</td></tr>`;
}

// ---- branded template (white background, dark text, red accents, Poppins) ----
function renderHtml(p: EnquiryPayload): string {
  const kind = KIND_LABELS[p.kind];
  const productRows =
    row("Product", p.product) +
    row("Product code", p.productCode) +
    row("Category", p.category) +
    row("Catalogue reference", p.catalogueRef) +
    row("Quantity", p.quantity);
  const contactRows =
    row("Name", p.name) +
    row("Email", p.email) +
    row("Phone", p.phone) +
    row("Company", p.company);
  const submitted = new Date().toLocaleString("en-GB", { timeZone: "Asia/Riyadh", dateStyle: "full", timeStyle: "short" });

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(kind)}</title></head>
<body style="margin:0;padding:0;background:#f4f2ef;">
<div style="max-width:640px;margin:0 auto;padding:24px 16px;font-family:Poppins,Arial,Helvetica,sans-serif;color:#1f1a17;">
  <div style="background:#b82020;border-radius:14px 14px 0 0;padding:20px 28px;">
    <h1 style="margin:0;font-size:20px;letter-spacing:.06em;text-transform:uppercase;color:#fff;">Oriental Equipments Trading Est.</h1>
    <p style="margin:6px 0 0;font-size:13px;color:#ffe3e3;">New website enquiry &mdash; ${esc(kind)}</p>
  </div>
  <div style="background:#ffffff;border:1px solid #e5e0da;border-top:none;border-radius:0 0 14px 14px;padding:24px 28px;">
    <h2 style="margin:0 0 12px;font-size:16px;color:#b82020;text-transform:uppercase;letter-spacing:.05em;">Customer details</h2>
    <table style="width:100%;border-collapse:collapse;font-size:14px;" cellpadding="0" cellspacing="0">
      ${contactRows.replaceAll('<tr><th', '<tr style="border-bottom:1px solid #f0ece6;"><th').replaceAll('<td>', '<td style="padding:8px 0;color:#1f1a17;">').replaceAll('<th scope="row"', '<th scope="row" align="left" style="padding:8px 16px 8px 0;width:170px;color:#6b625a;font-weight:600;white-space:nowrap;"')}
    </table>
    ${productRows ? `<h2 style="margin:22px 0 12px;font-size:16px;color:#b82020;text-transform:uppercase;letter-spacing:.05em;">Product information</h2>
    <table style="width:100%;border-collapse:collapse;font-size:14px;" cellpadding="0" cellspacing="0">
      ${productRows.replaceAll('<tr><th', '<tr style="border-bottom:1px solid #f0ece6;"><th').replaceAll('<td>', '<td style="padding:8px 0;color:#1f1a17;">').replaceAll('<th scope="row"', '<th scope="row" align="left" style="padding:8px 16px 8px 0;width:170px;color:#6b625a;font-weight:600;white-space:nowrap;"')}
    </table>` : ""}
    ${(p.message ?? "").trim() ? `<h2 style="margin:22px 0 12px;font-size:16px;color:#b82020;text-transform:uppercase;letter-spacing:.05em;">Requirements</h2>
    <p style="margin:0;font-size:14px;line-height:1.6;white-space:pre-wrap;background:#faf8f5;border:1px solid #e5e0da;border-radius:10px;padding:14px 16px;">${esc((p.message ?? "").trim())}</p>` : ""}
    <p style="margin:22px 0 0;font-size:12px;color:#8a817a;">Submitted ${esc(submitted)} (AST)${p.page ? ` &middot; Page: <span style="word-break:break-all;">${esc(p.page)}</span>` : ""}</p>
    <p style="margin:18px 0 0;">
      <a href="mailto:${esc(p.email ?? "")}?subject=Re: your enquiry to Oriental Equipments Trading Est."
        style="display:inline-block;background:#b82020;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 26px;border-radius:999px;">Reply to customer</a>
    </p>
  </div>
  <p style="margin:14px 4px 0;font-size:11px;color:#8a817a;">This enquiry was submitted via the Oriental Equipments Trading Est. website contact forms.</p>
</div>
</body></html>`;
}

let resend: Resend | null = null;
function client(): Resend {
  const key = import.meta.env.RESEND_API_KEY;
  if (!key) throw new Error("Email service is not configured (missing RESEND_API_KEY).");
  return (resend ??= new Resend(key));
}

export interface SendResult {
  ok: boolean;
  error?: string;
}

export async function sendEnquiryEmail(p: EnquiryPayload): Promise<SendResult> {
  const from = import.meta.env.RESEND_FROM_EMAIL;
  const to = import.meta.env.CONTACT_EMAIL;
  if (!from || !to) return { ok: false, error: "Email routing is not configured." };

  const name = (p.name ?? "").trim();
  const subject = `Website enquiry — ${KIND_LABELS[p.kind]}${(p.product ?? "").trim() ? ` — ${(p.product ?? "").trim()}` : ""} — ${name}`;

  try {
    const { error } = await client().emails.send({
      from,
      to: [to],
      // The customer's address is the Reply-To (never the sender — we must not
      // spoof a domain we don't control, or the mail fails SPF/DKIM).
      replyTo: (p.email ?? "").trim(),
      subject: subject.slice(0, 180),
      html: renderHtml(p),
      text: buildText(p),
    });
    if (error) {
      console.error("Resend delivery rejected the enquiry:", error.message);
      return { ok: false, error: "The email service rejected the enquiry." };
    }
    return { ok: true };
  } catch (e) {
    console.error("Enquiry email failed to send:", e instanceof Error ? e.message : "unknown error");
    return { ok: false, error: "The enquiry could not be sent right now. Please try again." };
  }
}

function buildText(p: EnquiryPayload): string {
  return [
    `Enquiry type: ${KIND_LABELS[p.kind]}`,
    `Name: ${p.name ?? ""}`,
    `Email: ${p.email ?? ""}`,
    p.phone && `Phone: ${p.phone}`,
    p.company && `Company: ${p.company}`,
    p.product && `Product: ${p.product}`,
    p.productCode && `Product code: ${p.productCode}`,
    p.category && `Category: ${p.category}`,
    p.catalogueRef && `Catalogue reference: ${p.catalogueRef}`,
    p.quantity && `Quantity: ${p.quantity}`,
    "",
    "Requirements:",
    (p.message ?? "(not specified)").trim(),
    "",
    `Submitted: ${new Date().toISOString()}`,
    p.page && `Page: ${p.page}`,
  ].filter((l): l is string => typeof l === "string").join("\n");
}
