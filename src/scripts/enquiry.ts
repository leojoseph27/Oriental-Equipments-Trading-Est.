// enquiry.ts — shared submission adapter used by the contact widget (call back
// + email enquiry) and the product quote modal. All enquiries POST to the
// server endpoint /api/send-enquiry, which validates and delivers via Resend
// (src/lib/email.ts). No API key ever reaches the browser.

export const COMPANY_EMAIL = 'orientaltradest@gmail.com';

export type EnquiryKind = 'quote-modal' | 'callback' | 'email-enquiry';
export type SubmitResult = { ok: true } | { ok: false; error: string };

/**
 * POST an enquiry to the server endpoint.
 * `fields` values must already be trimmed client-side strings.
 * Network/server failures surface a generic, actionable error message.
 */
export async function submitEnquiry(kind: EnquiryKind, fields: Record<string, string>): Promise<SubmitResult> {
  try {
    const res = await fetch('/api/send-enquiry', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind, ...fields, page: location.href }),
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (res.ok && data?.ok) return { ok: true };
    return { ok: false, error: data?.error || 'Your enquiry could not be sent. Please try again, or email us directly.' };
  } catch {
    return { ok: false, error: `A network problem prevented sending. Please try again, or email ${COMPANY_EMAIL} directly.` };
  }
}
